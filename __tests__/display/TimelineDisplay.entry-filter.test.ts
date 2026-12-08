/**
 * @jest-environment jsdom
 *
 * Sources ObjectProperty avec entryConditions (ex: Action.yaml — timeline
 * du suivi de l'action, ne montre que les entrées de suivie des personnes
 * dont le champ action pointe vers l'action courante) :
 * - seules les entrées matching sont affichées
 * - lignes en lecture seule : pas de bouton supprimer, edition no-op
 *   (le write-back écrirait le tableau FILTRÉ chez la personne et
 *   détruirait ses autres entrées)
 * - la source filtrée n'est pas une cible du bouton + (journal local seul)
 */

import { TimelineDisplay } from '../../src/display/TimelineDisplay';

const makeSubProperty = (name: string, title: string) => ({
    name,
    title,
    fillDisplay: jest.fn((value: any, update?: any) => {
        const span = document.createElement('span');
        span.className = `mock-fill-${name}`;
        span.textContent = String(value ?? '');
        (span as any)._update = update;
        return span;
    })
});

const makeObjectProperty = () => ({
    name: 'suivie',
    properties: {
        date: makeSubProperty('date', 'Date'),
        type: makeSubProperty('type', 'Type'),
        description: makeSubProperty('description', 'Description')
    },
    updateObject: jest.fn(async () => undefined),
    addProperty: jest.fn(async () => undefined),
    removeProperty: jest.fn(async () => undefined)
});

describe('TimelineDisplay - entryConditions sur les sources', () => {
    let objectProperty: any;
    let vault: any;
    let context: any;
    let resolveSource: jest.Mock;
    let personne: any;
    let personneDef: any;

    beforeEach(() => {
        objectProperty = makeObjectProperty();
        vault = { app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) } };
        context = {
            getName: () => 'Inauguration dans les Orres',
            getPath: () => 'Actions/Inauguration dans les Orres.md'
        };
        personneDef = {
            name: 'suivie',
            properties: {
                date: makeSubProperty('date', 'Date'),
                type: makeSubProperty('type', 'Type'),
                description: makeSubProperty('description', 'Description')
            },
            updateObject: jest.fn(async (values: any, update: any, index: number, property: any, value: any) => {
                const working = JSON.parse(JSON.stringify(values));
                working[index][property.name] = value;
                await update(working);
            }),
            removeProperty: jest.fn(async (values: any, update: any) => { await update([]); }),
            addProperty: jest.fn(async () => undefined)
        };
        personne = {
            getName: () => 'Théo Valex',
            getPath: () => 'Pers/Théo Valex.md',
            getPropertyValue: async (prop: string) => (prop === 'suivie' ? [
                { date: '2026-01-05', type: 'Appel', action: '[[Inauguration dans les Orres]]' },
                { date: '2026-02-10', type: 'Email', action: '[[Autre action]]' },
                { date: '2026-03-02', type: 'SMS', action: '[[Inauguration dans les Orres]]' }
            ] : undefined),
            updatePropertyValue: jest.fn(async () => undefined),
            getProperty: (prop: string) => (prop === 'suivie' ? personneDef : undefined)
        };
        resolveSource = jest.fn(async () => [personne]);
    });

    const getRows = (element: HTMLElement): HTMLTableRowElement[] =>
        [...element.querySelectorAll('table tr')].slice(1) as HTMLTableRowElement[];

    const renderTimeline = async (values: any[] = []) => {
        const display = new TimelineDisplay(objectProperty, vault, context, resolveSource);
        return display.render(
            {
                type: 'timeline',
                property: 'suivie',
                label: 'Accueil',
                sort: 'desc',
                columns: [
                    { property: 'date' },
                    { property: 'type', title: 'Type de contact' },
                    { property: 'description' },
                    { property: '_source', title: 'Contact' }
                ],
                sources: [{
                    class: 'Personne',
                    conditions: [{ property: 'suivie.action', type: 'contains', value: '$current' }],
                    property: 'suivie',
                    entryConditions: [{ property: 'action', type: 'equals', value: '$current' }]
                }]
            } as any,
            values,
            async () => undefined
        );
    };

    test('seules les entrées liées à l\'action courante sont affichées', async () => {
        const element = await renderTimeline();

        const rows = getRows(element);
        expect(rows.length).toBe(2);
        const text = element.textContent ?? '';
        expect(text).toContain('Appel');
        expect(text).toContain('SMS');
        expect(text).not.toContain('Email');
        // La ligne non liée n'est pas rendue du tout
        expect(personne.updatePropertyValue).not.toHaveBeenCalled();
    });

    test('lignes filtrées en lecture seule : pas de bouton supprimer, édition no-op', async () => {
        const element = await renderTimeline();

        const rows = getRows(element);
        // Pas de bouton de suppression sur les lignes de la source filtrée
        const deleteButtons = element.querySelectorAll('.metadata-delete-button');
        expect(deleteButtons.length).toBe(0);

        // Édition d'une cellule : l'update est no-op, rien n'est écrit
        // chez la personne (le tableau filtré ne doit jamais être écrit)
        const typeSpan = rows[0].querySelector('.mock-fill-type') as any;
        expect(typeSpan).not.toBeNull();
        await typeSpan._update('Rendez-vous');
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(personne.updatePropertyValue).not.toHaveBeenCalled();
        expect(personneDef.updateObject).not.toHaveBeenCalled();
    });

    test('la source filtrée n\'est pas une cible du bouton +', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        expect(addButton).not.toBeNull();
        // Seule la cible locale existe : clic = ajout direct (pas de menu)
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(element.querySelector('.timeline-add-target-menu')).toBeNull();
        expect(objectProperty.addProperty).toHaveBeenCalled();
    });

    test('le journal local reste éditable et supprimable en présence d\'une source filtrée', async () => {
        const element = await renderTimeline([
            { date: '2026-04-01', type: 'Stand', description: 'Local' }
        ]);

        const rows = getRows(element);
        expect(rows.length).toBe(3); // 1 locale + 2 filtrées
        // La ligne locale (Stand) garde son bouton de suppression
        const deleteButtons = [...element.querySelectorAll('.metadata-delete-button')];
        expect(deleteButtons.length).toBe(1);
        expect((element.textContent ?? '')).toContain('Stand');
    });
});
