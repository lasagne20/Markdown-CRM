/**
 * @jest-environment jsdom
 *
 * Flux d'ajout/suppression de la timeline au niveau DisplayRenderer, en
 * reproduisant les conditions de PRODUCTION :
 * - le display de fiche construit DisplayRenderer SANS updateCallback
 *   (cf. ClassConfigManager.getDisplay) : l'update du journal local
 *   DOIT passer par classe.updatePropertyValue, jamais par un
 *   context.updateValue inexistant
 * - les définitions ObjectProperty implémentent le vrai contrat
 *   addProperty/removeProperty/updateObject/reloadObjects (deep copy,
 *   update, reload sans conteneur -> warning)
 * - les fiches externes (personnes) écrivent via updatePropertyValue
 */

import { DisplayRenderer } from '../../src/display/DisplayRenderer';

const makeSubProperty = (name: string, title: string) => ({
    name,
    title,
    fillDisplay: jest.fn((value: any) => {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        span.textContent = String(value ?? '');
        return span;
    }),
    getDefaultValue: () => ''
});

// Définition ObjectProperty réaliste : même contrat que la vraie classe
// (deep copy de values, update, reloadObjects avec repli containerElement)
const makeRealisticObjectProperty = (name: string, subProps: Record<string, any>, appendFirst = false) => {
    const def: any = {
        name,
        properties: subProps,
        appendFirst,
        containerElement: null as any,
        async addProperty(values: any, update: (v: any) => Promise<void>, container?: any) {
            const newObject: any = {};
            for (const prop of Object.values(subProps) as any[]) {
                newObject[prop.name] = prop.getDefaultValue();
            }
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            if (def.appendFirst) { workingValues.unshift(newObject); }
            else { workingValues.push(newObject); }
            await update(workingValues);
            await def.reloadObjects(workingValues, update, container);
        },
        async removeProperty(values: any, update: (v: any) => Promise<void>, index: number, container?: any) {
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            workingValues.splice(index, 1);
            await update(workingValues);
            await def.reloadObjects(workingValues, update, container);
        },
        async updateObject(values: any, update: (v: any) => Promise<void>, index: number, property: any, value: any) {
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            if (!workingValues[index]) { workingValues[index] = {}; }
            workingValues[index][property.name] = value;
            await update(workingValues);
        },
        async reloadObjects(_values: any, _update: (v: any) => Promise<void>, specificContainer?: any) {
            const container = specificContainer || def.containerElement;
            if (!container) {
                // même warning que la vraie classe : aucun conteneur, skip
                return;
            }
        }
    };
    return def;
};

// Contexte Classe-like : store de métadonnées (comme metadataCache),
// updatePropertyValue persiste dans le store
const makeClasseContext = (name: string, path: string, store: Record<string, any>, defs?: Record<string, any>) => ({
    getName: () => name,
    getPath: () => path,
    getPropertyValue: async (prop: string) => store[prop],
    updatePropertyValue: jest.fn(async (prop: string, value: any) => {
        store[prop] = JSON.parse(JSON.stringify(value));
    }),
    getProperty: (prop: string) => defs?.[prop]
});

const flush = () => new Promise(resolve => setTimeout(resolve, 50));

describe('TimelineDisplay - flux ajout/suppression en conditions réelles', () => {
    let vault: any;
    let institutionStore: Record<string, any>;
    let marieStore: Record<string, any>;
    let institutionDef: any;
    let marieDef: any;
    let institution: any;
    let marie: any;
    let renderer: DisplayRenderer;

    beforeEach(() => {
        vault = { app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) } };

        institutionStore = {
            suivie: [{ date: '2026-03-01', type: 'SMS', description: 'Relance accueil' }]
        };
        marieStore = {
            suivie: [{ date: '2026-01-05', type: 'Appel' }]
        };

        institutionDef = makeRealisticObjectProperty('suivie', {
            date: makeSubProperty('date', 'Date'),
            interlocuteur: makeSubProperty('interlocuteur', 'Interlocuteur'),
            type: makeSubProperty('type', 'Type'),
            description: makeSubProperty('description', 'Description')
        }, true);

        marieDef = makeRealisticObjectProperty('suivie', {
            date: makeSubProperty('date', 'Date'),
            interlocuteur: makeSubProperty('interlocuteur', 'Interlocuteur'),
            type: makeSubProperty('type', 'Type'),
            description: makeSubProperty('description', 'Description')
        }, true);

        institution = makeClasseContext('Energ\'isère', 'Instits/Energ-isere.md', institutionStore, { suivie: institutionDef });
        marie = makeClasseContext('Marie Pierre Cucivet', 'Personnes/Marie.md', marieStore, { suivie: marieDef });

        // Comme ClassConfigManager.getDisplay : PAS d'updateCallback
        renderer = new DisplayRenderer(vault as any, { suivie: institutionDef } as any, institution as any);
        (renderer as any).getFilesForTable = jest.fn(async () => [marie]);
    });

    const item = {
        type: 'timeline' as const,
        title: 'Suivi des contacts',
        property: 'suivie',
        label: 'Accueil',
        sort: 'desc' as const,
        columns: [
            { property: 'date' },
            { property: 'interlocuteur' },
            { property: 'type' },
            { property: 'description' },
            { property: '_source', title: 'Contact' }
        ],
        sources: [
            { class: 'Personne', smartFilter: 'children', property: 'suivie' }
        ]
    };

    const openMenu = async (): Promise<HTMLElement[]> => {
        const el = await (renderer as any).renderTimeline(item);
        const addButton = el.querySelector('.metadata-add-button') as HTMLButtonElement;
        addButton.click();
        const targets = [...el.querySelectorAll('.timeline-add-target:not(.timeline-add-target-group)')] as HTMLElement[];
        expect(targets.length).toBe(2);
        return targets;
    };

    test("PLANTE : + puis Accueil écrit chez l'institution (updatePropertyValue) et la nouvelle ligne apparaît", async () => {
        const el = await (renderer as any).renderTimeline(item);
        const addButton = el.querySelector('.metadata-add-button') as HTMLButtonElement;
        addButton.click();
        const targets = [...el.querySelectorAll('.timeline-add-target:not(.timeline-add-target-group)')] as HTMLElement[];
        expect(targets.map((t) => t.textContent)).toEqual(['Accueil', 'Marie Pierre Cucivet']);

        targets[0].click();
        await flush();

        // L'écriture a atterri chez l'institution : sans updateCallback, le
        // repli doit passer par classe.updatePropertyValue (context.updateValue
        // n'existe pas -> l'écriture était un no-op silencieux)
        expect(institution.updatePropertyValue).toHaveBeenCalled();
        const [prop, value] = institution.updatePropertyValue.mock.calls[0];
        expect(prop).toBe('suivie');
        expect(value).toHaveLength(2); // ancienne entrée + nouvelle

        // Le re-render montre la nouvelle ligne : 1 entête + 2 lignes
        // institution + 1 ligne personne
        expect(el.querySelectorAll('table tr')).toHaveLength(4);
        const texts = [...el.querySelectorAll('table tr')].map((r) => r.textContent ?? '');
        expect(texts.filter((t) => t.includes('SMS')).length).toBe(1);
    });

    test("PLANTE : + puis une personne écrit chez elle et la nouvelle ligne apparaît", async () => {
        const el = await (renderer as any).renderTimeline(item);
        const addButton = el.querySelector('.metadata-add-button') as HTMLButtonElement;
        addButton.click();
        const targets = [...el.querySelectorAll('.timeline-add-target:not(.timeline-add-target-group)')] as HTMLElement[];
        expect(targets[1].textContent).toBe('Marie Pierre Cucivet');

        targets[1].click();
        await flush();

        // L'écriture a atterri chez MARIE, pas chez l'institution
        expect(marie.updatePropertyValue).toHaveBeenCalled();
        const [prop, value] = marie.updatePropertyValue.mock.calls[0];
        expect(prop).toBe('suivie');
        expect(value).toHaveLength(2);
        expect(institution.updatePropertyValue).not.toHaveBeenCalled();

        // Le re-render montre la nouvelle ligne de Marie
        expect(el.querySelectorAll('table tr')).toHaveLength(4); // entête + 1 inst + 2 marie
    });

    test("PLANTE : suppression d'une ligne du journal local persiste chez l'institution", async () => {
        const el = await (renderer as any).renderTimeline(item);

        // La ligne locale est la plus récente (2026-03-01) : rows[0]
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        expect(rows[0].textContent).toContain('2026-03-01');
        const deleteButton = rows[0].querySelector('.metadata-delete-button') as HTMLButtonElement;
        deleteButton.click();
        await flush();

        expect(institution.updatePropertyValue).toHaveBeenCalled();
        const [prop, value] = institution.updatePropertyValue.mock.calls[0];
        expect(prop).toBe('suivie');
        expect(value).toHaveLength(0);

        // Le re-render ne montre plus la ligne locale
        expect(el.querySelectorAll('table tr')).toHaveLength(2); // entête + 1 marie
    });

    test("PLANTE : suppression d'une ligne d'une personne persiste chez elle", async () => {
        const el = await (renderer as any).renderTimeline(item);

        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        // rows[1] = ligne de Marie (2026-01-05, plus ancienne)
        expect(rows[1].textContent).toContain('2026-01-05');
        const deleteButton = rows[1].querySelector('.metadata-delete-button') as HTMLButtonElement;
        deleteButton.click();
        await flush();

        expect(marie.updatePropertyValue).toHaveBeenCalled();
        const [prop, value] = marie.updatePropertyValue.mock.calls[0];
        expect(prop).toBe('suivie');
        expect(value).toHaveLength(0);
        expect(institution.updatePropertyValue).not.toHaveBeenCalled();

        // Le re-render ne montre plus la ligne de Marie
        expect(el.querySelectorAll('table tr')).toHaveLength(2); // entête + 1 inst
    });
});
