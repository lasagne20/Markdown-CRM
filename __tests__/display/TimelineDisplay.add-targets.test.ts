/**
 * @jest-environment jsdom
 *
 * Cibles d'ajout explicites de la timeline (item.targets) : résolues
 * depuis des liens listés dans une propriété de la fiche courante (ex:
 * clients.contacts d'une Action), avec addTemplate (valeurs initiales
 * des nouvelles entrées, $current = fiche courante). C'est ce qui fait
 * apparaître les personnes à sélectionner dans le menu du bouton +,
 * comme dans les institutions.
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
        type: { ...makeSubProperty('type', 'Type'), options: [{ name: 'Appel' }, { name: 'Email' }] },
        action: makeSubProperty('action', 'Action'),
        description: makeSubProperty('description', 'Description')
    },
    updateObject: jest.fn(async () => undefined),
    addProperty: jest.fn(async () => undefined),
    removeProperty: jest.fn(async () => undefined)
});

describe('TimelineDisplay - targets explicites (fromProperty + addTemplate)', () => {
    let objectProperty: any;
    let vault: any;
    let context: any;
    let resolveSource: jest.Mock;
    let catherineDef: any;
    let nathalieDef: any;

    const makePersonne = (name: string, def: any) => ({
        getName: () => name,
        getPath: () => `Pers/${name}.md`,
        getPropertyValue: async (prop: string) => (prop === 'suivie' ? [] : undefined),
        updatePropertyValue: jest.fn(async () => undefined),
        getProperty: (prop: string) => (prop === 'suivie' ? def : undefined)
    });

    beforeEach(() => {
        objectProperty = makeObjectProperty();
        catherineDef = makeObjectProperty();
        nathalieDef = makeObjectProperty();
        const catherine = makePersonne('Catherine Boissier', catherineDef);
        const nathalie = makePersonne('Nathalie Perrard', nathalieDef);

        vault = {
            app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) },
            getFromLink: jest.fn(async (link: string) =>
                link.includes('Catherine') ? catherine : (link.includes('Nathalie') ? nathalie : null))
        };
        context = {
            getName: () => 'Inauguration dans les Orres',
            getPath: () => 'Actions/Inauguration dans les Orres.md',
            getPropertyValue: async (prop: string) => (prop === 'clients' ? [
                { client: '[[Ecole saint didier]]', contacts: ['[[Catherine Boissier]]'] },
                { client: '[[Ecole B]]', contacts: ['[[Nathalie Perrard]]', '[[Catherine Boissier]]'] }
            ] : undefined)
        };
        resolveSource = jest.fn(async () => []);
    });

    const renderTimeline = async () => {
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
                    { property: '_source', title: 'Contact' }
                ],
                sources: [],
                targets: [{
                    fromProperty: 'clients.contacts',
                    property: 'suivie',
                    addTemplate: { action: '[[$current]]' }
                }]
            } as any,
            [],
            async () => undefined
        );
    };

    test('le menu du + propose Accueil + les personnes de clients.contacts (dédupliquées)', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const options = [...element.querySelectorAll('.timeline-add-target:not(.timeline-add-target-group)')]
            .map((o: HTMLElement) => o.textContent);
        // Catherine apparaît dans les deux entrées clients : dédupliquée
        expect(options).toEqual(['Accueil', 'Catherine Boissier', 'Nathalie Perrard']);
    });

    test('ajout direct chez une personne : template avec le lien vers l\'action courante', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const catherineOption = [...element.querySelectorAll('.timeline-add-target')]
            .find((o: HTMLElement) => o.textContent === 'Catherine Boissier') as HTMLElement;
        catherineOption.click();
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(catherineDef.addProperty).toHaveBeenCalledTimes(1);
        const call = catherineDef.addProperty.mock.calls[0];
        // addProperty(values, update, container, template)
        expect(call[3]).toEqual({ action: '[[Inauguration dans les Orres]]' });
    });

    test('envoi groupé : le template partagé est fusionné avec le addTemplate de chaque cible', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        // Ouvrir la modale d'envoi groupé
        const groupOption = element.querySelector('.timeline-add-target-group') as HTMLElement;
        groupOption.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        // Cocher Catherine, renseigner un type, valider (la modale est
        // un overlay rattaché au body)
        const checkboxes = [...document.querySelectorAll('.timeline-group-target')] as HTMLInputElement[];
        checkboxes.forEach(cb => { if (cb.dataset.label === 'Catherine Boissier') { cb.checked = true; } });
        const typeSelect = document.querySelector('.timeline-group-type') as HTMLSelectElement;
        typeSelect.value = 'Email';
        const addBtn = document.querySelector('.timeline-group-add') as HTMLElement;
        addBtn.click();
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(catherineDef.addProperty).toHaveBeenCalledTimes(1);
        const template = catherineDef.addProperty.mock.calls[0][3];
        expect(template.action).toBe('[[Inauguration dans les Orres]]');
        expect(template.type).toBe('Email');
        expect(typeof template.groupId).toBe('string');
        // Nathalie n'était pas cochée
        expect(nathalieDef.addProperty).not.toHaveBeenCalled();
    });
});
