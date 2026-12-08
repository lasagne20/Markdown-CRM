/**
 * @jest-environment jsdom
 *
 * Nouveau suivi ajouté un jour où des entrées existent déjà à la même
 * date : il doit apparaître EN HAUT (appendFirst -> index 0, tri stable
 * à date égale), pas en dessous.
 *
 * Ajout via le menu sur UNE PERSONNE : à date égale les lignes locales
 * (Accueil) passent avant les sources — le re-rendu post-ajout doit
 * donner la priorité à la fiche ciblée pour que la nouvelle ligne
 * apparaisse en premier.
 */

import { DisplayRenderer } from '../../src/display/DisplayRenderer';

const TODAY = '2026-12-08';

const makeSubProperty = (name: string) => ({
    name,
    title: name,
    fillDisplay: jest.fn((value: any) => {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        span.textContent = String(value ?? '');
        return span;
    }),
    // DateProperty réel : défaut = date du jour
    getDefaultValue: () => (name === 'date' ? TODAY : '')
});

const makeRealisticObjectProperty = (name: string, subProps: Record<string, any>) => {
    const def: any = {
        name,
        properties: subProps,
        appendFirst: true,
        async addProperty(values: any, update: (v: any) => Promise<void>, container?: any) {
            const newObject: any = {};
            for (const prop of Object.values(subProps) as any[]) {
                newObject[prop.name] = prop.getDefaultValue();
            }
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            // appendFirst : le nouvel élément part AU DÉBUT du tableau
            workingValues.unshift(newObject);
            await update(workingValues);
            await def.reloadObjects(workingValues, update, container);
        },
        async reloadObjects(_v: any, _u: any, c?: any) {
            if (!c && !def.containerElement) { return; }
        }
    };
    return def;
};

describe('Timeline - nouvel élément à date égale en haut', () => {
    test('ajout un jour où des entrées existent déjà : la nouvelle ligne est en premier', async () => {
        const store: Record<string, any> = {
            suivie: [
                { date: TODAY, description: 'premier suivi du jour' },
                { date: TODAY, description: 'deuxième suivi du jour' }
            ]
        };
        const context: any = {
            getName: () => 'Institution test',
            getPath: () => 'Instits/test.md',
            getPropertyValue: async (p: string) => store[p],
            updatePropertyValue: jest.fn(async (p: string, v: any) => {
                store[p] = JSON.parse(JSON.stringify(v));
            }),
            getProperty: () => undefined
        };
        const def = makeRealisticObjectProperty('suivie', {
            date: makeSubProperty('date'),
            description: makeSubProperty('description')
        });
        const vault: any = { app: { open: jest.fn(), setIcon: jest.fn((el: any) => el) } };

        const renderer = new DisplayRenderer(vault, { suivie: def } as any, context);
        const item = {
            type: 'timeline' as const,
            property: 'suivie',
            label: 'Accueil',
            sort: 'desc' as const
        };

        const el = await (renderer as any).renderTimeline(item);

        // Cible unique -> ajout direct
        const addButton = el.querySelector('.metadata-add-button') as HTMLButtonElement;
        addButton.click();
        await new Promise(r => setTimeout(r, 50));

        // La nouvelle entrée (index 0, date du jour) doit être la
        // PREMIÈRE ligne, au-dessus des deux entrées existantes du jour
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        expect(rows).toHaveLength(3);
        expect(rows[0].textContent).not.toContain('suivi du jour');
        expect(rows[1].textContent).toContain('premier suivi du jour');
        expect(rows[2].textContent).toContain('deuxième suivi du jour');
    });

    test('PLANTE : ajout via le menu sur une personne -> la nouvelle ligne passe devant les entrées Accueil de la même date', async () => {
        const theoStore: Record<string, any> = {
            suivie: [{ date: TODAY, description: 'ancien suivi théo' }]
        };
        const theo: any = {
            getName: () => 'Théo Valex',
            getPath: () => 'Pers/Théo.md',
            getPropertyValue: async (p: string) => theoStore[p],
            updatePropertyValue: jest.fn(async (p: string, v: any) => {
                theoStore[p] = JSON.parse(JSON.stringify(v));
            }),
            getProperty: () => undefined
        };
        const theoDef = makeRealisticObjectProperty('suivie', {
            date: makeSubProperty('date'),
            description: makeSubProperty('description')
        });

        const store: Record<string, any> = {
            suivie: [
                { date: TODAY, description: 'accueil matin' },
                { date: TODAY, description: 'accueil aprem' }
            ]
        };
        const context: any = {
            getName: () => 'Institution test',
            getPath: () => 'Instits/test.md',
            getPropertyValue: async (p: string) => store[p],
            updatePropertyValue: jest.fn(async (p: string, v: any) => {
                store[p] = JSON.parse(JSON.stringify(v));
            }),
            getProperty: () => undefined
        };
        const def = makeRealisticObjectProperty('suivie', {
            date: makeSubProperty('date'),
            description: makeSubProperty('description')
        });
        const vault: any = { app: { open: jest.fn(), setIcon: jest.fn((el: any) => el) } };

        const renderer = new DisplayRenderer(vault, { suivie: def } as any, context);
        (renderer as any).getFilesForTable = jest.fn(async () => [theo]);
        // Théo expose SA définition de suivie pour le write-back
        theo.getProperty = () => theoDef;

        const item = {
            type: 'timeline' as const,
            property: 'suivie',
            label: 'Accueil',
            sort: 'desc' as const,
            sources: [{ class: 'Personne', smartFilter: 'children', property: 'suivie' }]
        };

        const el = await (renderer as any).renderTimeline(item);

        // Menu des cibles : Accueil + Théo
        const addButton = el.querySelector('.metadata-add-button') as HTMLButtonElement;
        addButton.click();
        const targets = [...el.querySelectorAll('.timeline-add-target:not(.timeline-add-target-group)')] as HTMLElement[];
        expect(targets.map((t) => t.textContent)).toEqual(['Accueil', 'Théo Valex']);

        targets[1].click(); // ajout chez Théo
        await new Promise(r => setTimeout(r, 50));

        // La nouvelle ligne de Théo doit être EN PREMIER, devant les
        // entrées Accueil de la même date (priorité post-ajout : les
        // lignes de la fiche ciblée passent devant)
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        expect(rows).toHaveLength(4);
        expect(rows[0].textContent).not.toContain('accueil');
        expect(rows[0].textContent).not.toContain('ancien suivi théo');
        expect(rows[1].textContent).toContain('ancien suivi théo');
        expect(rows[2].textContent).toContain('accueil matin');
        expect(rows[3].textContent).toContain('accueil aprem');
    });
});
