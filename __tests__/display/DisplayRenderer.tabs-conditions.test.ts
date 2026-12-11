/**
 * @jest-environment jsdom
 *
 * Conditions d'affichage par onglet : un onglet d'un bloc tabs peut
 * porter ses propres conditions (évaluées sur la fiche courante,
 * comme les conditions d'item) ; s'il échoue, il n'est ni affiché ni
 * rendu. Cas d'usage : l'onglet Délégués visible uniquement sur les
 * institutions marquées relation "partenaire".
 */
import { DisplayRenderer } from '../../src/display/DisplayRenderer';

describe('Tabs - conditions d\'affichage par onglet', () => {
    let mockVault: any;
    let renderer: DisplayRenderer;
    let relationValue: any;

    function makeContext(): any {
        return {
            getName: jest.fn(() => 'TE 38'),
            getPath: jest.fn(() => 'Instits/TE 38.md'),
            getProperty: jest.fn((name: string) => ({
                read: async () => (name === 'relation' ? relationValue : null)
            })),
            getPropertyValue: jest.fn(async () => null)
        } as any;
    }

    beforeEach(() => {
        mockVault = {
            app: { workspace: {}, vault: {} },
            settings: {
                templateFolder: './templates',
                personalName: 'Test',
                configPath: './config'
            },
            conditionManager: {
                createValidationFunction: jest.fn(() => () => true)
            },
            getDynamicClassFactory: jest.fn(() => ({
                getClassConfig: jest.fn(async () => ({ parent: { folder: 'Actions' } })),
                getAllInstancesForClass: jest.fn(async () => [])
            }))
        } as any;
    });

    const partenaireCondition = {
        property: 'relation',
        type: 'contains',
        value: 'partenaire'
    };

    const tabsItem = {
        type: 'tabs',
        tabs: [
            { name: 'Suivie', items: [{ type: 'line', items: [] }] },
            {
                name: 'Délégués',
                conditions: [partenaireCondition],
                items: [{ type: 'line', items: [] }]
            },
            { name: 'Actions', items: [{ type: 'line', items: [] }] }
        ]
    };

    test('onglet affiché quand ses conditions sont remplies (relation partenaire)', async () => {
        relationValue = ['clients', 'partenaire'];
        renderer = new DisplayRenderer(mockVault, {}, makeContext());

        const el = await (renderer as any).renderTabs(tabsItem);
        const headers = [...el.querySelectorAll('.tab-header')].map(h => h.textContent);
        expect(headers).toEqual(['Suivie', 'Délégués', 'Actions']);
    });

    test('onglet masqué quand ses conditions échouent', async () => {
        relationValue = ['clients'];
        renderer = new DisplayRenderer(mockVault, {}, makeContext());

        const el = await (renderer as any).renderTabs(tabsItem);
        const headers = [...el.querySelectorAll('.tab-header')].map(h => h.textContent);
        expect(headers).toEqual(['Suivie', 'Actions']);
        // Aucun contenu rendu pour l'onglet masqué
        expect(el.querySelectorAll('.tab-content').length).toBe(2);
    });

    test('onglet masqué : le premier onglet visible reste actif', async () => {
        relationValue = null;
        renderer = new DisplayRenderer(mockVault, {}, makeContext());

        const el = await (renderer as any).renderTabs(tabsItem);
        const activeHeaders = el.querySelectorAll('.tab-header.active');
        expect(activeHeaders.length).toBe(1);
        expect(activeHeaders[0].textContent).toBe('Suivie');
    });

    test('tous les onglets masqués : conteneur vide', async () => {
        relationValue = null;
        renderer = new DisplayRenderer(mockVault, {}, makeContext());

        const allHidden = {
            type: 'tabs',
            tabs: [
                { name: 'A', conditions: [partenaireCondition], items: [] },
                { name: 'B', conditions: [partenaireCondition], items: [] }
            ]
        };
        const el = await (renderer as any).renderTabs(allHidden);
        expect(el.querySelectorAll('.tab-header').length).toBe(0);
        expect(el.querySelectorAll('.tab-content').length).toBe(0);
    });

    test('onglet sans conditions : toujours affiché (comportement inchangé)', async () => {
        relationValue = null;
        renderer = new DisplayRenderer(mockVault, {}, makeContext());

        const el = await (renderer as any).renderTabs(tabsItem);
        const headers = [...el.querySelectorAll('.tab-header')].map(h => h.textContent);
        expect(headers).toEqual(['Suivie', 'Actions']);
    });
});
