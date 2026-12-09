/**
 * @jest-environment jsdom
 *
 * addTemplate au niveau SOURCE de la timeline : les fiches résolues par
 * une source éditable (ex: les personnes des clients/financeurs d'une
 * action, via currentLink + groupes OU) sont les cibles du bouton +, et
 * les nouvelles entrées reçoivent le template résolu ($current = fiche
 * courante). Remplace item.targets quand la source couvre déjà les
 * mêmes personnes — pas de doublons dans le menu.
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

describe('TimelineDisplay - addTemplate au niveau source', () => {
    let objectProperty: any;
    let vault: any;
    let context: any;
    let resolveSource: jest.Mock;
    let alainDef: any;

    const makePersonne = (name: string, def: any) => ({
        getName: () => name,
        getPath: () => `Pers/${name}.md`,
        getPropertyValue: async (prop: string) => (prop === 'suivie' ? [] : undefined),
        updatePropertyValue: jest.fn(async () => undefined),
        getProperty: (prop: string) => (prop === 'suivie' ? def : undefined)
    });

    beforeEach(() => {
        objectProperty = makeObjectProperty();
        alainDef = makeObjectProperty();
        const alain = makePersonne('Alain Maffet', alainDef);

        vault = {
            app: { open: jest.fn(async () => undefined), setIcon: jest.fn((el: any) => el) },
            getFromLink: jest.fn(async () => null)
        };
        context = {
            getName: () => 'Action Combodo',
            getPath: () => 'Actions/Action Combodo.md',
            getPropertyValue: async (prop: string) => (prop === 'suivie' ? [] : undefined)
        };
        resolveSource = jest.fn(async () => [alain]);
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
                sources: [{
                    class: 'Personne',
                    // Groupes OU comme Action.yaml : l'operator DOIT
                    // arriver jusqu'à la résolution de source (régression :
                    // il était perdu et retombait sur AND)
                    operator: 'OR',
                    groups: [
                        { conditions: [{ conditionType: 'currentLink', linkProperty: 'clients.contacts' } as any] },
                        { conditions: [{ conditionType: 'currentLink', linkProperty: 'financeurs.contacts' } as any] }
                    ],
                    property: 'suivie',
                    addTemplate: { action: '[[$current]]' }
                }],
                targets: []
            } as any,
            [],
            async () => undefined
        );
    };

    test('operator de la source transmis à la résolution (sinon OU -> AND)', async () => {
        await renderTimeline();
        expect(resolveSource).toHaveBeenCalledWith(
            expect.objectContaining({ class: 'Personne', operator: 'OR' }),
            expect.anything()
        );
    });

    test('le menu du + propose Accueil + les fiches de la source', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const options = [...element.querySelectorAll('.timeline-add-target:not(.timeline-add-target-group)')]
            .map((o: HTMLElement) => o.textContent);
        expect(options).toEqual(['Accueil', 'Alain Maffet']);
    });

    test('ajout chez la fiche source : template avec le lien vers l\'action courante', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const alainOption = [...element.querySelectorAll('.timeline-add-target')]
            .find((o: HTMLElement) => o.textContent === 'Alain Maffet') as HTMLElement;
        alainOption.click();
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(alainDef.addProperty).toHaveBeenCalledTimes(1);
        const call = alainDef.addProperty.mock.calls[0];
        // addProperty(values, update, container, template)
        expect(call[3]).toEqual({ action: '[[Action Combodo]]' });
    });

    test('envoi groupé : le addTemplate de la source est fusionné avec le template partagé', async () => {
        const element = await renderTimeline();

        const addButton = element.querySelector('.metadata-add-button') as HTMLElement;
        addButton.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const groupOption = element.querySelector('.timeline-add-target-group') as HTMLElement;
        groupOption.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const checkboxes = [...document.querySelectorAll('.timeline-group-target')] as HTMLInputElement[];
        checkboxes.forEach(cb => { if (cb.dataset.label === 'Alain Maffet') { cb.checked = true; } });
        const typeSelect = document.querySelector('.timeline-group-type') as HTMLSelectElement;
        typeSelect.value = 'Email';
        const addBtn = document.querySelector('.timeline-group-add') as HTMLElement;
        addBtn.click();
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(alainDef.addProperty).toHaveBeenCalledTimes(1);
        const template = alainDef.addProperty.mock.calls[0][3];
        expect(template.action).toBe('[[Action Combodo]]');
        expect(template.type).toBe('Email');
        expect(typeof template.groupId).toBe('string');
    });
});
