/**
 * @jest-environment jsdom
 *
 * Lignes dérivées (sources sans `property`) de la timeline :
 * - mapping : colonne -> propriété de la fiche dérivée
 * - cellules stylées : rendu via fillDisplay des sous-propriétés du
 *   journal local, en lecture seule (mêmes widgets que les suivis)
 * - _source : lien vers la fiche dérivée, texte = label de la source
 *   sinon nom de la fiche
 * - repli sur le defaultValue de la sous-propriété quand la fiche
 *   dérivée n'a pas la valeur (ex: defaultCommercial)
 * - rowClass : classe CSS de la ligne, défaut timeline-derived-row
 */

import { TimelineDisplay, TimelineItem } from '../../src/display/TimelineDisplay';

const makeSubProperty = (name: string, title: string, defaultValue = '') => ({
    name,
    title,
    fillDisplay: jest.fn(function (this: any, value: any, _update: any) {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        // respecte le flag static posé temporairement par la timeline
        if (this && this.static) { span.classList.add('mock-static'); }
        span.textContent = String(value ?? '');
        return span;
    }),
    getDefaultValue: () => defaultValue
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
                interlocuteur: makeSubProperty('interlocuteur', 'Interlocuteur', '[[Défaut Commercial]]'),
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
        // colonne interlocuteur = 4e cellule, rendue par fillDisplay
        expect(cells[3].querySelector('.mock-fill-interlocuteur')?.textContent).toBe('[[Léo Dupont]]');
    });

    test("cellules stylées statiques : fillDisplay des sous-propriétés locales, flag static posé puis restauré", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        // date rendue par fillDisplay de la DateProperty locale
        expect(cells[0].querySelector('.mock-fill-date')?.textContent).toBe('2026-10-15');
        // type rendu par fillDisplay avec la valeur fixe du defaults, en statique
        const typeSpan = cells[2].querySelector('.mock-fill-type');
        expect(typeSpan?.textContent).toBe('Action');
        expect(typeSpan?.classList.contains('mock-static')).toBe(true);
        // la date aussi est statique (pas d'édition sur une ligne dérivée)
        expect(cells[0].querySelector('.mock-fill-date')?.classList.contains('mock-static')).toBe(true);
        // le flag static de la définition partagée est restauré après le rendu
        expect(objectProperty.properties.type.static).toBeUndefined();
        expect(objectProperty.properties.date.static).toBeUndefined();
    });

    test("_source : lien vers la fiche dérivée, texte = label de la source", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        const link = cells[1].querySelector('a.file-link') as HTMLAnchorElement;
        expect(link).not.toBeNull();
        expect(link.textContent).toBe('Action');
        link.onclick?.(new MouseEvent('click') as any);
        await new Promise(r => setTimeout(r, 10));
        expect(vault.app.open).toHaveBeenCalledWith('Actions/Inauguration AlpCoeur Energies.md');
    });

    test("_source sans label : texte = nom de la fiche dérivée", async () => {
        const item: TimelineItem = {
            ...baseItem,
            sources: [{ class: 'Action', smartFilter: 'children' }]
        };
        const row = await renderAndGetDerivedRow(item);
        const cells = [...row.querySelectorAll('td')];
        const link = cells[1].querySelector('a.file-link') as HTMLAnchorElement;
        expect(link.textContent).toBe('Inauguration AlpCoeur Energies');
    });

    test("repli defaultValue : fiche sans commercial -> défaut de la sous-propriété (defaultCommercial)", async () => {
        actionFiche.getPropertyValue = async (prop: string) => {
            if (prop === 'date') { return '2026-10-15'; }
            return undefined; // pas de commercial sur la fiche
        };
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        // interlocuteur : repli sur getDefaultValue de la sous-propriété locale
        expect(cells[3].querySelector('.mock-fill-interlocuteur')?.textContent).toBe('[[Défaut Commercial]]');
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

    test("description : cellule totalement vide (aucun widget) sans valeur", async () => {
        const row = await renderAndGetDerivedRow();
        const cells = [...row.querySelectorAll('td')];
        // pas de widget rendu pour une valeur vide : cellule nue
        expect(cells[4].querySelector('.mock-fill-description')).toBeNull();
        expect(cells[4].textContent).toBe('');
        // le fillDisplay de description n'a jamais été appelé
        expect(objectProperty.properties.description.fillDisplay).not.toHaveBeenCalled();
    });
});
