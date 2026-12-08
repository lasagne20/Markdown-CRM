/**
 * @jest-environment jsdom
 *
 * Lignes dérivées (sources sans `property`) de la timeline :
 * - mapping : colonne -> propriété de la fiche dérivée
 * - cellules stylées : rendu via fillDisplay des sous-propriétés du
 *   journal local, en lecture seule (mêmes widgets que les suivis)
 * - nameColumn : lien vers la fiche, texte = valeur résolue si présente
 * - rowClass : classe CSS de la ligne, défaut timeline-derived-row
 */

import { TimelineDisplay, TimelineItem } from '../../src/display/TimelineDisplay';

const makeSubProperty = (name: string, title: string) => ({
    name,
    title,
    fillDisplay: jest.fn((value: any, _update: any) => {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        span.textContent = String(value ?? '');
        return span;
    }),
    getDefaultValue: () => ''
});

describe('TimelineDisplay - lignes dérivées (mapping, style, lien, rowClass)', () => {
    let objectProperty: any;
    let vault: any;
    let context: any;
    let actionFiche: any;
    let resolveSource: jest.Mock;
    let display: TimelineDisplay;

    beforeEach(() => {
        objectProperty = {
            name: 'suivie',
            properties: {
                date: makeSubProperty('date', 'Date'),
                type: makeSubProperty('type', 'Type de contact'),
                interlocuteur: makeSubProperty('interlocuteur', 'Interlocuteur'),
                description: makeSubProperty('description', 'Description')
            }
        };
        vault = { app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) } };
        context = {
            getName: () => 'Energ\'isère',
            getPropertyValue: async () => []
        };
        actionFiche = {
            getName: () => 'Inauguration AlpCoeur Energies',
            getPath: () => 'Actions/Inauguration AlpCoeur Energies.md',
            getPropertyValue: async (prop: string) => {
                if (prop === 'date') { return '2026-10-15'; }
                // valeur FileProperty brute : lien wiki [[...]]
                if (prop === 'commercial') { return '[[Léo Dupont]]'; }
                return undefined;
            },
            getProperty: () => undefined
        };
        resolveSource = jest.fn(async () => [actionFiche]);
        display = new TimelineDisplay(objectProperty, vault, context, resolveSource as any);
    });

    const baseItem: TimelineItem = {
        type: 'timeline',
        property: 'suivie',
        label: 'Accueil',
        sort: 'desc',
        columns: [
            { property: 'date' },
            { property: '_source', title: 'Contact' },
            { property: 'type', title: 'Type de contact' },
            { property: 'interlocuteur' },
            { property: 'description' }
        ],
        sources: [
            {
                class: 'Action',
                smartFilter: 'children',
                label: 'Action',
                mapping: { interlocuteur: 'commercial' },
                defaults: { type: 'Action' },
                nameColumn: 'interlocuteur',
                rowClass: 'timeline-action-row'
            }
        ]
    };

    const renderAndGetDerivedRow = async (item: TimelineItem = baseItem) => {
        const el = await display.render(item, [], async () => {});
        // aucune entrée locale : la seule ligne est celle de la fiche dérivée
        const rows = [...el.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
        expect(rows).toHaveLength(1);
        return rows[0];
    };

    test("mapping : la colonne interlocuteur lit la propriété commercial de la fiche", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        // colonne interlocuteur = 4e cellule (date, _source, type, interlocuteur, description)
        const interlocuteurCell = cells[3];
        // la valeur FileProperty brute [[Léo Dupont]] s'affiche sans crochets
        expect(interlocuteurCell.textContent).toContain('Léo Dupont');
        expect(interlocuteurCell.textContent).not.toContain('[[');
    });

    test("cellules stylées : la date passe par fillDisplay de la sous-propriété locale (lecture seule)", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        // date rendue par fillDisplay de la DateProperty locale, pas en texte brut
        expect(cells[0].querySelector('.mock-fill-date')).not.toBeNull();
        expect(cells[0].querySelector('.mock-fill-date')?.textContent).toBe('2026-10-15');
        // type rendu par fillDisplay avec la valeur fixe du defaults
        expect(cells[2].querySelector('.mock-fill-type')?.textContent).toBe('Action');
    });

    test("nameColumn : lien vers la fiche dérivée, texte = valeur résolue (pas le nom du fichier)", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        const link = cells[3].querySelector('a.file-link') as HTMLAnchorElement;
        expect(link).not.toBeNull();
        expect(link.textContent).toBe('Léo Dupont');
        // le clic ouvre la fiche de l'ACTION, pas celle du commercial
        link.onclick?.(new MouseEvent('click') as any);
        await new Promise(r => setTimeout(r, 10));
        expect(vault.app.open).toHaveBeenCalledWith('Actions/Inauguration AlpCoeur Energies.md');
    });

    test("rowClass : classe de la source sur la ligne, défaut timeline-derived-row sans config", async () => {
        const row = await renderAndGetDerivedRow();
        expect(row.classList.contains('timeline-action-row')).toBe(true);

        const itemNoRowClass: TimelineItem = {
            ...baseItem,
            sources: [{ class: 'Action', smartFilter: 'children', label: 'Action' }]
        };
        const el = await display.render(itemNoRowClass, [], async () => {});
        const derived = el.querySelectorAll('table tr')[1] as HTMLTableRowElement;
        expect(derived.classList.contains('timeline-derived-row')).toBe(true);
    });

    test("description : cellule vide sans mapping ni default sur la fiche", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        expect(cells[4].textContent).toBe('');
    });
});
