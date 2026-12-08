/**
 * @jest-environment jsdom
 *
 * Blocs "crm-display" : rendu context-less du même vocabulaire YAML que
 * display.items (source.class, conditions, groupBy...) dans un fichier
 * quelconque sans fichier courant (dashboards type "Listes contacts.md").
 *
 * DynamicTable est mocké : on teste le câblage DashboardRenderer ->
 * DisplayRenderer (résolution de source, colonnes transmises), pas le
 * rendu du tableau lui-même (couvert par les tests DynamicTable).
 */

import { DashboardRenderer } from '../../src/display/DashboardRenderer';
import { DynamicTable } from '../../src/display/DynamicTable';

jest.mock('../../src/display/DynamicTable', () => ({
    DynamicTable: jest.fn().mockImplementation(() => {
        const table = document.createElement('table');
        table.className = 'mock-dynamic-table';
        return {
            getTable: jest.fn().mockResolvedValue(table),
            // Le rendu réel passe par getContainer (barre d'export + table)
            getContainer: jest.fn().mockReturnValue(table)
        };
    })
}));

describe('DashboardRenderer - blocs crm-display sans fichier courant', () => {
    let vault: any;
    let instances: any[];

    const makeInstance = (etat: string | undefined) => ({
        name: 'Action',
        getPropertyValue: jest.fn(async (prop: string) =>
            prop === 'etat' ? etat : undefined),
        getProperty: jest.fn(() => undefined)
    });

    beforeEach(() => {
        instances = [
            makeInstance('Payé'),
            makeInstance('Signé'),
            makeInstance('Payé')
        ];
        vault = {
            getDynamicClassFactory: () => ({
                getAllInstancesForClass: jest.fn().mockResolvedValue(instances)
            }),
            conditionManager: {
                createValidationFunction: jest.fn(() => async () => true)
            }
        };
    });

    describe('item table', () => {
        it('résout la source par classe et transmet la config au DynamicTable', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
items:
  - type: table
    title: "Toutes les actions"
    source:
      class: Action
    columns:
      - name: "Nom"
        propertyName: _fileName
        sort: true
`);

            expect(container.querySelector('table.mock-dynamic-table')).toBeTruthy();
            expect(DynamicTable).toHaveBeenCalledWith(
                instances,
                expect.objectContaining({
                    source: { class: 'Action' },
                    columns: [{ name: 'Nom', propertyName: '_fileName', sort: true }]
                }),
                vault,
                expect.anything() // contexte vide, pas de fichier courant
            );
        });

        it('passe les conditions de la source au vault', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
items:
  - type: table
    source:
      class: Action
      conditions:
        - property: etat
          type: contains
          value: "Payé"
`);

            expect(vault.conditionManager.createValidationFunction).toHaveBeenCalled();
        });
    });

    describe('item circle', () => {
        it('groupe par la propriété groupBy avec count par défaut', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
items:
  - type: circle
    title: "Actions par état"
    source:
      class: Action
    groupBy: etat
`);

            expect(container.querySelector('.crm-circle-display')).toBeTruthy();
            const labels = Array.from(container.querySelectorAll('.crm-circle-legend-label'))
                .map(el => el.textContent);
            expect(labels).toEqual(['Payé', 'Signé']);
            // 2 Payé, 1 Signé
            const values = Array.from(container.querySelectorAll('.crm-circle-legend-value'))
                .map(el => el.textContent);
            expect(values[0]).toContain('2');
            expect(values[1]).toContain('1');
        });

        it('les fichiers sans valeur de groupBy partagent le segment isolé "—"', async () => {
            instances.push(makeInstance(undefined));
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
items:
  - type: circle
    source:
      class: Action
    groupBy: etat
`);

            const labels = Array.from(container.querySelectorAll('.crm-circle-legend-label'))
                .map(el => el.textContent);
            expect(labels).toContain('—');
        });
    });

    describe('containers et erreurs', () => {
        it('line/column imbriquent les items', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
items:
  - type: line
    items:
      - type: circle
        source:
          class: Action
        groupBy: etat
`);

            expect(container.querySelectorAll('.crm-circle-display').length).toBe(1);
        });

        it('item property ignoré sans crash (pas de contexte)', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
items:
  - type: property
    name: etat
`);

            // Rendu, pas d'exception, pas d'erreur affichée
            expect(container.querySelector('.crm-dashboard-error')).toBeNull();
        });

        it('YAML invalide : message d erreur dans le bloc', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, 'items: [ type: table');

            expect(container.querySelector('.crm-dashboard-error')).toBeTruthy();
            expect(container.textContent).toContain('YAML invalide');
        });

        it('sans liste items : message d erreur', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, 'title: rien');

            expect(container.querySelector('.crm-dashboard-error')).toBeTruthy();
            expect(container.textContent).toContain('items');
        });

        it('liste YAML directe acceptée (sans la clé items)', async () => {
            const renderer = new DashboardRenderer(vault);
            const container = document.createElement('div');

            await renderer.render(container, `
- type: circle
  source:
    class: Action
  groupBy: etat
`);

            expect(container.querySelector('.crm-circle-display')).toBeTruthy();
        });
    });
});
