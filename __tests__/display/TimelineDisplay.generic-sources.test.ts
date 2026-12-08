/**
 * @jest-environment jsdom
 *
 * Timeline générique multi-sources :
 * - journal local (entrées de l'ObjectProperty du fichier courant, éditable)
 * - sources ObjectProperty d'autres fiches (entrées éditables, write-back
 *   chez la fiche d'origine : updateObject/removeProperty/addProperty de
 *   la définition de CETTE fiche)
 * - sources de fiches dérivées (lignes en lecture seule, colonnes lues via
 *   getPropertyValue, valeurs fixes via defaults, lien vers la fiche)
 * - colonnes déclarées avec renommage, pseudo-colonnes _source / _name
 * - bouton + : choix de la cible quand plusieurs sources éditables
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
    createAddButton: jest.fn(() => {
        const b = document.createElement('button');
        b.className = 'metadata-add-button';
        return b;
    }),
    createDeleteButton: jest.fn(() => {
        const b = document.createElement('button');
        b.className = 'metadata-delete-button';
        return b;
    })
});

// Définition d'ObjectProperty d'une fiche externe (ex: Personne.suivie).
// Mêmes membres que l'ObjectProperty locale : updateObject et removeProperty
// travaillent sur le couple (values, update) de la fiche propriétaire.
const makeExternalPropertyDef = () => {
    const def: any = {
        name: 'suivie',
        properties: {
            date: makeSubProperty('date', 'Date'),
            interlocuteur: makeSubProperty('interlocuteur', 'Interlocuteur'),
            type: makeSubProperty('type', 'Type'),
            description: makeSubProperty('description', 'Description')
        },
        updateObject: jest.fn(async (values: any, update: any, index: number, property: any, value: any) => {
            const working = JSON.parse(JSON.stringify(values));
            if (!working[index]) { working[index] = {}; }
            working[index][property.name] = value;
            await update(working);
        }),
        removeProperty: jest.fn(async (values: any, update: any) => {
            await update([]);
        }),
        addProperty: jest.fn(async () => undefined)
    };
    def.createDeleteButton = jest.fn((values: any, update: any, index: number) => {
        const b = document.createElement('button');
        b.className = 'metadata-delete-button';
        b.onclick = () => def.removeProperty(values, update, index, undefined);
        return b;
    });
    return def;
};

const makeFiche = (name: string, path: string, suivieValues: any, propDef: any) => ({
    getName: () => name,
    getPath: () => path,
    getPropertyValue: async (prop: string) => (prop === 'suivie' ? suivieValues : undefined),
    updatePropertyValue: jest.fn(async () => undefined),
    getProperty: (prop: string) => (prop === 'suivie' ? propDef : undefined)
});

const makeInstance = (name: string, path: string, props: Record<string, any>, propDefs?: Record<string, any>) => ({
    getName: () => name,
    getPath: () => path,
    getPropertyValue: async (prop: string) => props[prop],
    getProperty: (prop: string) => propDefs?.[prop]
});

describe('TimelineDisplay - sources génériques', () => {
    let objectProperty: any;
    let vault: any;
    let context: any;
    let resolveSource: jest.Mock;

    beforeEach(() => {
        objectProperty = makeObjectProperty();
        vault = { app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) } };
        context = {
            name: 'Commune',
            getName: () => '38110 - Saint-Jean',
            getPath: () => 'Communes/Saint-Jean.md'
        };
        resolveSource = jest.fn(async () => [] as any[]);
    });

    const getRows = (element: HTMLElement): HTMLTableRowElement[] =>
        [...element.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];
    const getHeader = (element: HTMLElement) =>
        [...element.querySelectorAll('table tr')][0] as HTMLTableRowElement;
    const noop = async () => undefined;

    const baseItem = {
        type: 'timeline' as const,
        property: 'suivie',
        label: 'Accueil',
        sort: 'desc' as const,
        columns: [
            { property: 'date' },
            { property: 'interlocuteur' },
            { property: 'type', title: 'Type de contact' },
            { property: 'description' },
            { property: '_source', title: 'Contact' }
        ]
    };

    test('fusion commune + personnes + actions : ordre chronologique, colonnes déclarées, renommage, _source', async () => {
        const marieDef = makeExternalPropertyDef();
        const marie = makeFiche('Marie Pierre Cucivet', 'Personnes/Marie.md', [
            { date: '2026-01-05', type: 'Appel' },
            { date: '2026-02-10', type: 'Email' }
        ], marieDef);
        const atelier = makeInstance('Atelier énergie', 'Actions/Atelier.md', { date: '2026-01-20' });
        resolveSource = jest.fn(async (source: any) => {
            if (source.class === 'Personne') { return [marie]; }
            if (source.class === 'Action') { return [atelier]; }
            return [];
        });

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                sources: [
                    { class: 'Personne', conditions: [{ property: 'postes.institution', type: 'equals', value: 'current' }], property: 'suivie' },
                    { class: 'Action', smartFilter: 'children', label: 'Action' }
                ]
            } as any,
            [{ date: '2026-03-01', type: 'SMS', description: 'Relance accueil' }],
            noop
        );

        // En-tête : colonnes déclarées, avec renommage
        const header = getHeader(element);
        expect(header.cells[2].textContent).toBe('Type de contact');
        expect(header.cells[4].textContent).toBe('Contact');

        // 1 ligne locale + 2 lignes personne + 1 ligne action, tri desc
        const rows = getRows(element);
        expect(rows).toHaveLength(4);
        expect(rows[0].cells[0].textContent).toContain('2026-03-01'); // locale
        expect(rows[1].cells[0].textContent).toContain('2026-02-10'); // Marie
        expect(rows[2].cells[0].textContent).toContain('2026-01-20'); // Action
        expect(rows[3].cells[0].textContent).toContain('2026-01-05'); // Marie

        // _source : label pour la ligne locale et l'action, lien vers la fiche pour les personnes
        expect(rows[0].cells[4].textContent).toBe('Accueil');
        const marieLink = rows[1].cells[4].querySelector('a.file-link') as HTMLAnchorElement;
        expect(marieLink.textContent).toBe('Marie Pierre Cucivet');
        expect(rows[2].cells[4].textContent).toBe('Action');
        expect(rows[3].cells[4].textContent).toBe('Marie Pierre Cucivet');

        // La ligne action est en lecture seule (classe dédiée, pas de bouton)
        expect(rows[2].classList.contains('timeline-action-row')).toBe(true);
        expect(rows[2].cells[5].querySelector('.metadata-delete-button')).toBeNull();
    });

    test('write-back : édition d\'une cellule d\'une ligne personne écrit chez la personne', async () => {
        const marieDef = makeExternalPropertyDef();
        const marieValues = [{ date: '2026-01-05', type: 'Appel' }];
        const marie = makeFiche('Marie Pierre Cucivet', 'Personnes/Marie.md', marieValues, marieDef);
        resolveSource = jest.fn(async () => [marie]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                sources: [{ class: 'Personne', conditions: [{ property: 'postes.institution', type: 'equals', value: 'current' }], property: 'suivie' }]
            } as any,
            [{ date: '2026-03-01', type: 'SMS' }],
            noop
        );

        // La cellule date de la ligne personne a été rendue par la définition externe
        const dateCalls = marieDef.properties.date.fillDisplay.mock.calls;
        expect(dateCalls.length).toBeGreaterThan(0);
        const updateCell = dateCalls[0][1] as (value: any) => Promise<void>;
        await updateCell('2026-05-01');

        // updateObject de la définition de la PERSONNE, pas de la propriété locale
        expect(marieDef.updateObject).toHaveBeenCalledWith(
            marieValues,
            expect.any(Function),
            0,
            expect.objectContaining({ name: 'date' }),
            '2026-05-01'
        );
        // Le write-back atterrit chez la personne
        expect(marie.updatePropertyValue).toHaveBeenCalledWith('suivie', [
            { date: '2026-05-01', type: 'Appel' }
        ]);
        // La propriété locale n'a pas servi à écrire
        expect(objectProperty.updateObject).not.toHaveBeenCalled();
    });

    test('write-back : suppression d\'une ligne personne passe par la définition de la personne', async () => {
        const marieDef = makeExternalPropertyDef();
        const marieValues = [{ date: '2026-01-05', type: 'Appel' }, { date: '2026-02-10', type: 'Email' }];
        const marie = makeFiche('Marie Pierre Cucivet', 'Personnes/Marie.md', marieValues, marieDef);
        resolveSource = jest.fn(async () => [marie]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                sources: [{ class: 'Personne', conditions: [], property: 'suivie' }]
            } as any,
            [],
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(2);
        // Tri desc : rows[0] = l'entrée la plus récente (index 1 du tableau de Marie)
        const deleteButton = rows[0].querySelector('.metadata-delete-button') as HTMLButtonElement;
        deleteButton.click();
        expect(marieDef.removeProperty).toHaveBeenCalledWith(marieValues, expect.any(Function), 1, undefined);
    });

    test('sources dérivées : colonnes lues via getPropertyValue, defaults pour les valeurs absentes, _name en lien, lecture seule', async () => {
        const atelier = makeInstance('Atelier énergie', 'Actions/Atelier.md', { date: '2026-01-20' });
        resolveSource = jest.fn(async () => [atelier]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                columns: [
                    { property: 'date' },
                    { property: 'type' },
                    { property: '_name', title: 'Fiche' }
                ],
                sources: [{ class: 'Action', smartFilter: 'children', label: 'Action', defaults: { type: 'Action' } }]
            } as any,
            [],
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(1);
        expect(rows[0].cells[0].textContent).toBe('2026-01-20');
        // Valeur absente -> defaults
        expect(rows[0].cells[1].textContent).toBe('Action');
        // _name : lien cliquable vers la fiche
        const link = rows[0].cells[2].querySelector('a.file-link') as HTMLAnchorElement;
        expect(link.textContent).toBe('Atelier énergie');
        link.click();
        expect(vault.app.open).toHaveBeenCalledWith('Actions/Atelier.md');
        // Pas de bouton de suppression
        expect(rows[0].cells[3].querySelector('.metadata-delete-button')).toBeNull();
    });

    test('lignes locales : label _source, édition et suppression inchangées (comportement historique)', async () => {
        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { ...baseItem, sources: [{ class: 'Action', smartFilter: 'children', label: 'Action' }] } as any,
            [{ date: '2026-03-01', type: 'SMS' }],
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(1);
        expect(rows[0].cells[4].textContent).toBe('Accueil');
        // Cellules rendues par la définition locale, update branché sur le
        // couple (values, update) local
        expect(objectProperty.properties.date.fillDisplay).toHaveBeenCalled();
        expect(objectProperty.createDeleteButton).toHaveBeenCalledWith(
            [{ date: '2026-03-01', type: 'SMS' }],
            expect.any(Function),
            0,
            element
        );
    });

    test('valeurs JSON string d\'une fiche externe sont parsées', async () => {
        const marieDef = makeExternalPropertyDef();
        const marie = makeFiche(
            'Marie Pierre Cucivet',
            'Personnes/Marie.md',
            JSON.stringify([{ date: '2026-01-05', type: 'Appel' }]),
            marieDef
        );
        resolveSource = jest.fn(async () => [marie]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { ...baseItem, sources: [{ class: 'Personne', conditions: [], property: 'suivie' }] } as any,
            [],
            noop
        );

        expect(getRows(element)).toHaveLength(1);
        expect(getRows(element)[0].cells[0].textContent).toContain('2026-01-05');
    });

    test('date nulle d\'une ligne personne en fin de timeline', async () => {
        const marieDef = makeExternalPropertyDef();
        const marie = makeFiche('Marie', 'Personnes/Marie.md', [
            { date: null, type: 'Appel' },
            { date: '2026-02-10', type: 'Email' }
        ], marieDef);
        resolveSource = jest.fn(async () => [marie]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            { ...baseItem, sources: [{ class: 'Personne', conditions: [], property: 'suivie' }] } as any,
            [{ date: '2026-03-01', type: 'SMS' }],
            noop
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(3);
        expect(rows[0].cells[0].textContent).toContain('2026-03-01');
        expect(rows[1].cells[0].textContent).toContain('2026-02-10');
        expect(rows[2].cells[0].textContent).toContain('');
    });

    test('bouton + multi-cibles : menu Accueil + personnes, ajout chez la cible choisie', async () => {
        const marieDef = makeExternalPropertyDef();
        const marieValues = [{ date: '2026-01-05', type: 'Appel' }];
        const marie = makeFiche('Marie Pierre Cucivet', 'Personnes/Marie.md', marieValues, marieDef);
        resolveSource = jest.fn(async () => [marie]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                sources: [{ class: 'Personne', conditions: [{ property: 'postes.institution', type: 'equals', value: 'current' }], property: 'suivie' }]
            } as any,
            [],
            noop
        );

        const addButton = element.querySelector('.metadata-add-button') as HTMLButtonElement;
        expect(addButton).not.toBeNull();
        addButton.click();

        // Menu de cibles : Accueil (local) + Marie
        const targets = [...element.querySelectorAll('.timeline-add-target')];
        expect(targets.map((t) => t.textContent)).toEqual(['Accueil', 'Marie Pierre Cucivet']);

        // Choix de Marie : ajout chez elle, avec SES valeurs et SON update
        (targets[1] as HTMLButtonElement).click();
        expect(marieDef.addProperty).toHaveBeenCalledWith(marieValues, expect.any(Function), undefined);
        expect(objectProperty.addProperty).not.toHaveBeenCalled();
    });

    test('bouton + cible unique (aucune source éditable externe) : bouton historique de l\'ObjectProperty', async () => {
        const atelier = makeInstance('Atelier énergie', 'Actions/Atelier.md', { date: '2026-01-20' });
        resolveSource = jest.fn(async () => [atelier]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                sources: [{ class: 'Action', smartFilter: 'children', label: 'Action' }]
            } as any,
            [],
            noop
        );

        expect(objectProperty.createAddButton).toHaveBeenCalledWith([], expect.any(Function), element);
        // Pas de menu
        expect(element.querySelector('.timeline-add-target-menu')).toBeNull();
    });

    test('lignes dérivées : propriété dérivée (absente des métadonnées brutes) lue via property.read', async () => {
        // Cas réel : date d'une Action = RangeDateProperty dérivée de
        // animations.date — getPropertyValue lit les métadonnées brutes
        // (undefined), la valeur vient de property.read
        const atelier = makeInstance('Inauguration', 'Actions/Inauguration.md', {}, {
            date: { read: jest.fn(async () => '2026-10-15') }
        });
        resolveSource = jest.fn(async () => [atelier]);

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                ...baseItem,
                sources: [{ class: 'Action', smartFilter: 'children', label: 'Action' }]
            } as any,
            [{ date: '2026-03-01', type: 'SMS' }],
            noop
        );

        // La date dérivée s'affiche dans la colonne Date et sert au tri :
        // 2026-10-15 est postérieur à 2026-03-01, donc tri desc -> action en premier
        const rows = getRows(element);
        expect(rows).toHaveLength(2);
        expect(rows[0].cells[0].textContent).toBe('2026-10-15');
        expect(rows[1].cells[0].textContent).toContain('2026-03-01');
        expect(atelier.getProperty('date').read).toHaveBeenCalled();
    });

    test('rétro-compat : config actions convertie en source générique, rendu identique', async () => {
        const atelier = makeInstance('Atelier énergie', 'Actions/Atelier.md', { date: '2026-01-20' });

        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        const element = await display.render(
            {
                type: 'timeline',
                property: 'suivie',
                actions: {
                    source: { class: 'Action', smartFilter: 'children' },
                    date: 'date',
                    typeLabel: 'Animation'
                }
            } as any,
            [{ date: '2026-03-01', type: 'SMS' }],
            noop,
            [atelier]
        );

        const rows = getRows(element);
        expect(rows).toHaveLength(2);
        // Tri desc : 2026-03-01 (locale) puis 2026-01-20 (action)
        const actionRow = rows[1];
        expect(actionRow.classList.contains('timeline-action-row')).toBe(true);
        expect(actionRow.cells[0].textContent).toBe('2026-01-20');
        // typeLabel -> colonne type
        expect(actionRow.cells[2].textContent).toBe('Animation');
        // Lien vers la fiche dans la colonne description (comportement historique)
        const link = actionRow.cells[3].querySelector('a.file-link') as HTMLAnchorElement;
        expect(link.textContent).toBe('Atelier énergie');
        // Ligne locale inchangée : bouton de suppression présent
        expect(rows[0].cells[4].querySelector('.metadata-delete-button')).not.toBeNull();
    });
});
