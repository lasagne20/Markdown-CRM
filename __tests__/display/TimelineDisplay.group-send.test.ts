/**
 * @jest-environment jsdom
 *
 * Envoi groupé de suivi : modale « Envoi groupé » depuis le menu du +,
 * une entrée identique (template date/type/description + groupId
 * invisible partagé) écrite chez chaque cible cochée, badge de groupe
 * sur les lignes, suppression groupée partout ou seule.
 */

import { TimelineDisplay, TimelineItem } from '../../src/display/TimelineDisplay';

const TODAY = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const makeSubProperty = (name: string, title: string, defaultValue = '') => ({
    name,
    title,
    fillDisplay: jest.fn((value: any) => {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        span.textContent = String(value ?? '');
        return span;
    }),
    getDefaultValue: () => defaultValue
});

const makeTypeProperty = () => ({
    name: 'type',
    title: 'Type de contact',
    fillDisplay: jest.fn((value: any) => {
        const span = document.createElement('span');
        span.textContent = String(value ?? '');
        return span;
    }),
    getDefaultValue: () => '',
    options: [{ name: 'Appel', color: 'blue' }, { name: 'Email', color: 'green' }]
});

// Définition ObjectProperty réaliste : contrat addProperty avec template
// (valeurs initiales de la nouvelle entrée) + removeProperty
const makeRealisticObjectProperty = (name: string, subProps: Record<string, any>) => {
    const def: any = {
        name,
        properties: subProps,
        appendFirst: true,
        async addProperty(values: any, update: (v: any) => Promise<void>, _container?: any, template?: Record<string, any>) {
            const newObject: any = {};
            for (const prop of Object.values(subProps) as any[]) {
                newObject[prop.name] = prop.getDefaultValue();
            }
            Object.assign(newObject, template ?? {});
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            workingValues.unshift(newObject);
            await update(workingValues);
        },
        async removeProperty(values: any, update: (v: any) => Promise<void>, index: number, _container?: any) {
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            workingValues.splice(index, 1);
            await update(workingValues);
        },
        async updateObject(values: any, update: (v: any) => Promise<void>, index: number, property: any, value: any) {
            const workingValues: any[] = values ? JSON.parse(JSON.stringify(values)) : [];
            workingValues[index] = { ...(workingValues[index] ?? {}), [property.name]: value };
            await update(workingValues);
        }
    };
    return def;
};

const makeFiche = (name: string, path: string, store: Record<string, any>, def: any) => ({
    getName: () => name,
    getPath: () => path,
    getPropertyValue: async (p: string) => store[p],
    updatePropertyValue: jest.fn(async (p: string, v: any) => {
        store[p] = JSON.parse(JSON.stringify(v));
    }),
    getProperty: (p: string) => (p === 'suivie' ? def : undefined)
});

const flush = () => new Promise(r => setTimeout(r, 50));

// La modale d'envoi groupé est un overlay plein écran rattaché au
// body (cliquable même en bas de vue) - nettoyé entre les tests
const openGroupModalFrom = async (el: HTMLElement) => {
    el.querySelector('.metadata-add-button')!.click();
    (el.querySelector('.timeline-add-target-group') as HTMLElement).click();
    return document.querySelector('.timeline-group-modal') as HTMLElement;
};

describe('TimelineDisplay - envoi groupé de suivi', () => {
    let objectProperty: any;
    let vault: any;
    let institutionStore: Record<string, any>;
    let marieStore: Record<string, any>;
    let paulineStore: Record<string, any>;
    let institution: any;
    let localUpdate: (v: any) => Promise<void>;
    let marie: any;
    let pauline: any;
    let display: TimelineDisplay;

    beforeEach(() => {
        institutionStore = { suivie: [] };
        marieStore = { suivie: [] };
        paulineStore = { suivie: [] };

        const subProps = () => ({
            date: makeSubProperty('date', 'Date'),
            type: makeTypeProperty(),
            description: makeSubProperty('description', 'Description')
        });
        objectProperty = makeRealisticObjectProperty('suivie', subProps());
        const marieDef = makeRealisticObjectProperty('suivie', subProps());
        const paulineDef = makeRealisticObjectProperty('suivie', subProps());

        vault = { app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) } };
        institution = {
            getName: () => 'Energ\'isère',
            getPropertyValue: async (p: string) => institutionStore[p],
            updatePropertyValue: jest.fn(async (p: string, v: any) => {
                institutionStore[p] = JSON.parse(JSON.stringify(v));
            })
        };
        marie = makeFiche('Marie Cucivet', 'Pers/Marie.md', marieStore, marieDef);
        pauline = makeFiche('Pauline Fleurent', 'Pers/Pauline.md', paulineStore, paulineDef);

        // update du journal local : ecrit dans le store via updatePropertyValue
        // (meme cablage que DisplayRenderer en production)
        localUpdate = (v: any) => institution.updatePropertyValue('suivie', v);
        display = new TimelineDisplay(objectProperty, vault, institution, async () => [marie, pauline]);
    });

    afterEach(() => {
        document.querySelector('.timeline-group-modal-backdrop')?.remove();
    });

    const item: TimelineItem = {
        type: 'timeline',
        property: 'suivie',
        label: 'Accueil',
        sort: 'desc',
        columns: [
            { property: 'date' },
            { property: '_source', title: 'Contact' },
            { property: 'type', title: 'Type de contact' },
            { property: 'description' }
        ],
        sources: [{ class: 'Personne', smartFilter: 'children', property: 'suivie' }]
    };

    test("le menu propose « Envoi groupé » qui ouvre une modale (cibles, type, description, date)", async () => {
        const el = await display.render(item, [], localUpdate);
        el.querySelector('.metadata-add-button')!.click();
        const groupOption = el.querySelector('.timeline-add-target-group') as HTMLElement;
        expect(groupOption).not.toBeNull();
        expect(groupOption.textContent).toContain('Envoi groupé');

        groupOption.click();
        const modal = document.querySelector('.timeline-group-modal') as HTMLElement;
        expect(modal).not.toBeNull();
        // cibles : Accueil + les 2 personnes
        const checkboxes = [...modal.querySelectorAll('.timeline-group-target')] as HTMLInputElement[];
        expect(checkboxes.map((c) => c.dataset.label)).toEqual(['Accueil', 'Marie Cucivet', 'Pauline Fleurent']);
        // champs : type (options de la sous-propriété), description, date (aujourd'hui)
        const typeSelect = modal.querySelector('.timeline-group-type') as HTMLSelectElement;
        expect([...typeSelect.options].map((o) => o.value)).toEqual(['', 'Appel', 'Email']);
        expect(modal.querySelector('.timeline-group-description')).not.toBeNull();
        const dateInput = modal.querySelector('.timeline-group-date') as HTMLInputElement;
        expect(dateInput.value).toBe(TODAY);
    });

    test("PLANTE : envoi groupé écrit une entrée identique (template + même groupId) chez chaque cible cochée", async () => {
        const el = await display.render(item, [], localUpdate);
        const modal = await openGroupModalFrom(el);

        const checkboxes = [...modal.querySelectorAll('.timeline-group-target')] as HTMLInputElement[];
        checkboxes[0].checked = true; // Accueil
        checkboxes[1].checked = true; // Marie
        (modal.querySelector('.timeline-group-type') as HTMLSelectElement).value = 'Email';
        (modal.querySelector('.timeline-group-description') as HTMLTextAreaElement).value = 'Newsletter décembre';
        (modal.querySelector('.timeline-group-add') as HTMLElement).click();
        await flush();

        // écrit chez Accueil et Marie, pas chez Pauline (non cochée)
        expect(institutionStore.suivie).toHaveLength(1);
        expect(marieStore.suivie).toHaveLength(1);
        expect(paulineStore.suivie).toHaveLength(0);

        const accueilEntry = institutionStore.suivie[0];
        const marieEntry = marieStore.suivie[0];
        // template appliqué : date du jour, type, description
        expect(accueilEntry.date).toBe(TODAY);
        expect(accueilEntry.type).toBe('Email');
        expect(accueilEntry.description).toBe('Newsletter décembre');
        expect(marieEntry.type).toBe('Email');
        // même groupe : groupId identique, clé invisible partagée
        expect(accueilEntry.groupId).toBeTruthy();
        expect(marieEntry.groupId).toBe(accueilEntry.groupId);
        expect(institution.updatePropertyValue).toHaveBeenCalledTimes(1);
        expect(marie.updatePropertyValue).toHaveBeenCalledTimes(1);
    });

    test("PLANTE : une cible qui plante n'empêche pas l'écriture chez les autres", async () => {
        const el = await display.render(item, [], localUpdate);
        const modal = await openGroupModalFrom(el);

        marie.updatePropertyValue.mockRejectedValue(new Error('fichier verrouillé'));
        const checkboxes = [...modal.querySelectorAll('.timeline-group-target')] as HTMLInputElement[];
        checkboxes[0].checked = true;
        checkboxes[1].checked = true;
        (modal.querySelector('.timeline-group-add') as HTMLElement).click();
        await flush();

        expect(institutionStore.suivie).toHaveLength(1);
        // Marie a échoué mais l'erreur est isolée, pas de crash
        expect(marieStore.suivie).toHaveLength(0);
    });

    test("PLANTE : les lignes d'un même groupe portent un badge listant les contacts du groupe", async () => {
        const GROUP = 'grp-123';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        paulineStore.suivie = [{ date: '2026-05-01', type: 'Appel', description: 'appel perso' }];

        const el = await display.render(item, institutionStore.suivie, localUpdate);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        const badges = rows.filter((r) => r.querySelector('.timeline-group-badge'));
        expect(badges).toHaveLength(2);
        const badge = badges[0].querySelector('.timeline-group-badge') as HTMLElement;
        expect(badge.title).toContain('Marie Cucivet');
        expect(badge.textContent).toContain('2');
        // la ligne non groupée de Pauline n'a pas de badge
        const paulineRow = rows.find((r) => r.textContent!.includes('appel perso'))!;
        expect(paulineRow.querySelector('.timeline-group-badge')).toBeNull();
    });

    test("PLANTE : suppression groupée « partout » retire l'entrée chez toutes les fiches du groupe", async () => {
        const GROUP = 'grp-456';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];

        const el = await display.render(item, institutionStore.suivie, localUpdate);
        // le re-render post-suppression remplace le conteneur : il faut
        // un parent pour que replaceWith s'applique (comme en production)
        const host = document.createElement('div');
        host.appendChild(el);
        document.body.appendChild(host);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        const groupedRow = rows.find((r) => r.querySelector('.timeline-group-badge'))!;
        (groupedRow.querySelector('.metadata-delete-button') as HTMLElement).click();

        // menu de suppression : partout (2) ou seulement cette ligne
        const menu = host.querySelector('.timeline-delete-menu') as HTMLElement;
        expect(menu).not.toBeNull();
        const everywhere = menu.querySelector('.timeline-delete-everywhere') as HTMLElement;
        expect(everywhere.textContent).toContain('2');
        everywhere.click();
        await flush();

        expect(institutionStore.suivie).toHaveLength(0);
        expect(marieStore.suivie).toHaveLength(0);
        // re-render : plus aucune ligne groupée
        const remaining = [...host.querySelectorAll('table tr')].slice(1);
        expect(remaining).toHaveLength(0);
        host.remove();
    });

    test("PLANTE : suppression « seulement cette ligne » retire uniquement la ligne cliquée", async () => {
        const GROUP = 'grp-789';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];

        const el = await display.render(item, institutionStore.suivie, localUpdate);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        const accueilRow = rows.find((r) => r.textContent!.includes('Newsletter') && r.querySelector('.timeline-group-badge'))!;
        (accueilRow.querySelector('.metadata-delete-button') as HTMLElement).click();

        const menu = el.querySelector('.timeline-delete-menu') as HTMLElement;
        (menu.querySelector('.timeline-delete-only') as HTMLElement).click();
        await flush();

        expect(institutionStore.suivie).toHaveLength(0);
        expect(marieStore.suivie).toHaveLength(1);
    });

    test("PLANTE : groupDisplay names - UNE SEULE ligne par groupe, noms empilés cliquables", async () => {
        const GROUP = 'grp-names';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        paulineStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];

        const namesItem: TimelineItem = {
            ...item,
            groupDisplay: 'names',
            groupOpenTab: 'Suivie'
        };
        const el = await display.render(namesItem, institutionStore.suivie, localUpdate);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        // le groupe de 3 contacts = UNE ligne, pas une par personne
        expect(rows).toHaveLength(1);

        const names = rows[0].querySelector('.timeline-group-names') as HTMLElement;
        expect(names).not.toBeNull();
        expect(rows[0].querySelector('.timeline-group-badge')).toBeNull();
        const links = [...names.querySelectorAll('a.file-link')] as HTMLAnchorElement[];
        expect(links.map((l) => l.textContent)).toEqual(['Accueil', 'Marie Cucivet', 'Pauline Fleurent']);
    });

    test("PLANTE : groupDisplay names - suppression « partout » retire les copies chez toutes les fiches", async () => {
        const GROUP = 'grp-collapse';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];

        const namesItem: TimelineItem = {
            ...item,
            groupDisplay: 'names'
        };
        const el = await display.render(namesItem, institutionStore.suivie, localUpdate);
        const host = document.createElement('div');
        host.appendChild(el);
        document.body.appendChild(host);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        expect(rows).toHaveLength(1);

        (rows[0].querySelector('.metadata-delete-button') as HTMLElement).click();
        const menu = host.querySelector('.timeline-delete-menu') as HTMLElement;
        (menu.querySelector('.timeline-delete-everywhere') as HTMLElement).click();
        await flush();

        // l'unique ligne affichée représentait 2 copies : les deux partent
        expect(institutionStore.suivie).toHaveLength(0);
        expect(marieStore.suivie).toHaveLength(0);
        expect([...host.querySelectorAll('table tr')].slice(1)).toHaveLength(0);
        host.remove();
    });

    test("PLANTE : clic sur un nom du groupe ouvre la fiche du contact directement sur l'onglet Suivie", async () => {
        const GROUP = 'grp-open';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];

        const namesItem: TimelineItem = {
            ...item,
            groupDisplay: 'names',
            groupOpenTab: 'Suivie'
        };
        const el = await display.render(namesItem, institutionStore.suivie, localUpdate);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        const names = rows[0].querySelector('.timeline-group-names') as HTMLElement;
        const marieLink = ([...names.querySelectorAll('a.file-link')] as HTMLAnchorElement[])
            .find((l) => l.textContent === 'Marie Cucivet')!;
        marieLink.onclick?.(new MouseEvent('click') as any);
        await new Promise(r => setTimeout(r, 10));

        // ouverture de la fiche de Marie AVEC l'onglet Suivie
        expect(vault.app.open).toHaveBeenCalledWith('Pers/Marie.md', false, { tab: 'Suivie' });
    });

    test("sans groupDisplay, le badge reste le comportement par défaut", async () => {
        const GROUP = 'grp-default';
        institutionStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];
        marieStore.suivie = [{ date: TODAY, type: 'Email', description: 'Newsletter', groupId: GROUP }];

        const el = await display.render(item, institutionStore.suivie, localUpdate);
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        expect(rows.filter((r) => r.querySelector('.timeline-group-badge'))).toHaveLength(2);
        expect(rows[0].querySelector('.timeline-group-names')).toBeNull();
    });
});