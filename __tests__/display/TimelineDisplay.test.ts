/**
 * @jest-environment jsdom
 *
 * Timeline display : fusion chronologique des entries d'une ObjectProperty
 * (journal manuel éditable) et de sources additionnelles — entrées
 * d'ObjectProperty d'autres fiches (éditables, write-back) et fiches
 * dérivées (lecture seule, jamais dupliquées dans la propriété).
 */

import { TimelineDisplay } from '../../src/display/TimelineDisplay';

const makeSubProperty = (name: string, title: string) => ({
    name,
    title,
    fillDisplay: jest.fn((value: any) => {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        span.textContent = String(value ?? '');
        return span;
    })
});

// ObjectProperty simulée : mêmes membres publics utilisés par TimelineDisplay
const makeObjectProperty = () => ({
    name: 'suivie',
    properties: {
        date: makeSubProperty('date', 'Date'),
        interlocuteur: makeSubProperty('interlocuteur', 'Interlocuteur'),
        type: makeSubProperty('type', 'Type'),
        description: makeSubProperty('description', 'Description')
    },
    updateObject: jest.fn(async () => undefined),
    addProperty: jest.fn(async () => undefined),
    removeProperty: jest.fn(async () => undefined)
});

const makeAction = (name: string, path: string, date: string | null) => ({
    name: 'Action',
    getName: () => name,
    getPath: () => path,
    getPropertyValue: async (prop: string) => (prop === 'date' ? date : undefined)
});

// Source dérivée équivalente à l'ancienne config actions : label, lien vers
// la fiche dans la colonne description, "Action" dans la colonne type
const actionSource = (extra: any = {}) => ({
    class: 'Action',
    smartFilter: 'children',
    label: 'Action',
    nameColumn: 'description',
    defaults: { type: 'Action' },
    ...extra
});

describe('TimelineDisplay - fusion chronologique', () => {
    let objectProperty: any;
    let vault: any;
    let context: any;
    let resolveSource: jest.Mock;

    beforeEach(() => {
        objectProperty = makeObjectProperty();
        vault = { app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) } };
        context = {
            name: 'Institution',
            getName: () => 'Ecole de Saint-Clair de la Tour',
            getPath: () => 'Institution/Ecole.md'
        };
        resolveSource = jest.fn(async () => [] as any[]);
    });

    const getRows = (element: HTMLElement): HTMLTableRowElement[] =>
        [...element.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
    const noop = async () => undefined;

    test('PLANTE : entrées manuelles + actions fusionnées, tri desc par défaut (recent en premier)', async () => {
        const values = [
            { id: 'a', date: '2026-02-01', type: 'Email' },
            { id: 'b', date: '2026-01-05', type: 'Appel' }
        ];
        const actions = [
            makeAction('Atelier énergie', 'Actions/Atelier.md', '2026-01-20'),
            makeAction('Atelier milieu aquatique', 'Actions/Aquatique.md', '2025-11-15')
        ];
        resolveSource = jest.fn(async () => actions);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { type: 'timeline', property: 'suivie', sources: [actionSource()] },
            values,
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(4);
        // Ordre chronologique desc : 2026-02-01, 2026-01-20 (Action), 2026-01-05, 2025-11-15
        expect(rows[0].cells[0].textContent).toContain('2026-02-01');
        expect(rows[1].cells[0].textContent).toContain('2026-01-20');
        expect(rows[1].classList.contains('timeline-derived-row')).toBe(true);
        expect(rows[2].cells[0].textContent).toContain('2026-01-05');
        expect(rows[3].cells[0].textContent).toContain('2025-11-15');
        expect(rows[3].classList.contains('timeline-derived-row')).toBe(true);
    });

    test('PLANTE : ligne action en lecture seule - colonnes type/description (lien cliquable), pas de bouton', async () => {
        resolveSource = jest.fn(async () => [
            makeAction('Atelier énergie', 'Actions/Atelier.md', '2026-01-20')
        ]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { type: 'timeline', property: 'suivie', sources: [actionSource()] } as any,
            [{ id: 'a', date: '2026-01-05', type: 'Appel' }],
            noop
        );

        const rows = getRows(element);
        const actionRow = rows[0];
        expect(actionRow.classList.contains('timeline-derived-row')).toBe(true);
        // L'ordre des colonnes suit les sous-propriétés : date/interlocuteur/type/description
        expect(actionRow.cells[0].textContent).toBe('2026-01-20');
        expect(actionRow.cells[2].textContent).toBe('Action');
        // Description : lien cliquable vers la fiche
        const link = actionRow.cells[3].querySelector('a.file-link') as HTMLAnchorElement;
        expect(link).not.toBeNull();
        expect(link.textContent).toBe('Atelier énergie');
        link.click();
        expect(vault.app.open).toHaveBeenCalledWith('Actions/Atelier.md');
        // Pas de bouton de suppression sur une ligne dérivée
        expect(actionRow.cells[4].querySelector('.metadata-delete-button')).toBeNull();
    });

    test("PLANTE : entrées manuelles restent éditables (fillDisplay + delete), bouton d'ajout présent", async () => {
        const values = [{ id: 'a', date: '2026-01-05', type: 'Appel', description: 'Premier appel' }];
        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { type: 'timeline', property: 'suivie' } as any,
            values,
            noop
        );

        // Bouton d'ajout présent (construit par la timeline, même classes
        // que celui de l'ObjectProperty)
        expect(element.querySelector('.metadata-add-button')).not.toBeNull();

        // Chaque cellule manuelle passe par fillDisplay de la sous-propriété
        expect(objectProperty.properties.date.fillDisplay).toHaveBeenCalled();
        expect(objectProperty.properties.description.fillDisplay).toHaveBeenCalled();

        // Bouton de suppression sur les lignes manuelles uniquement :
        // removeProperty SANS conteneur (le re-render est fait par la
        // timeline, pas par reloadObjects qui rendrait le mode standard)
        const rows = getRows(element);
        expect(rows).toHaveLength(1);
        const deleteButton = rows[0].cells[4].querySelector('.metadata-delete-button') as HTMLButtonElement;
        expect(deleteButton).not.toBeNull();
        deleteButton.click();
        expect(objectProperty.removeProperty).toHaveBeenCalledWith(
            values,
            expect.any(Function),
            0,
            undefined
        );
    });

    test('PLANTE : dates nulles en fin de timeline, tri asc configurable, defaults de colonne', async () => {
        resolveSource = jest.fn(async () => [
            makeAction('Atelier', 'Actions/A.md', '2025-11-15')
        ]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                type: 'timeline',
                property: 'suivie',
                sort: 'asc',
                sources: [actionSource({ label: 'Animation', defaults: { type: 'Animation' } })]
            },
            [{ id: 'a', date: null, type: 'Email' }, { id: 'b', date: '2026-01-05', type: 'Appel' }],
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(3);
        // Tri asc : 2025-11-15 (Action) puis 2026-01-05, date nulle TOUJOURS en fin
        expect(rows[0].cells[0].textContent).toBe('2025-11-15');
        expect(rows[1].cells[0].textContent).toContain('2026-01-05');
        expect(rows[2].classList.contains('timeline-derived-row')).toBe(false);
        // defaults configurable (équivalent de l'ancien typeLabel)
        expect(rows[0].cells[2].textContent).toBe('Animation');
    });

    test('PLANTE : sans sources, la timeline rend uniquement les entrées manuelles triées', async () => {
        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { type: 'timeline', property: 'suivie' } as any,
            [{ id: 'b', date: '2026-02-01' }, { id: 'a', date: '2025-12-31' }],
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(2);
        expect(rows[0].classList.contains('timeline-derived-row')).toBe(false);
        expect(rows[0].cells[0].textContent).toContain('2026-02-01');
        expect(rows[1].cells[0].textContent).toContain('2025-12-31');
    });

    test('PLANTE : source des fiches dérivées résolue par le résolveur injecté (getFilesForTable)', async () => {
        const source = actionSource({
            smartFilter: 'children',
            conditions: [{ property: 'etat', type: 'equalsAny', values: ['Réalisé'] }]
        });
        resolveSource = jest.fn(async () => [
            makeAction('Atelier', 'Actions/A.md', '2026-01-20')
        ]);
        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);

        const element = await display.render(
            { type: 'timeline', property: 'suivie', sources: [source] } as any,
            [] as any,
            noop
        );

        expect(resolveSource).toHaveBeenCalledWith(
            {
                class: 'Action',
                smartFilter: 'children',
                conditions: [{ property: 'etat', type: 'equalsAny', values: ['Réalisé'] }],
                groups: undefined
            },
            context
        );
        const rows = getRows(element);
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('Atelier');
    });
});
