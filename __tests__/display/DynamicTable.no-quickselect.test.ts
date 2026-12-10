/**
 * @jest-environment jsdom
 *
 * Boutons de sélection rapide (quickSelect des DateProperty) :
 * présents sur la fiche (getDisplay direct), ABSENTS des cellules de
 * table — en table ils encombrent la cellule (4 boutons par ligne) et
 * n'ont de sens que dans le contexte de la fiche.
 */

import { DynamicTable } from '../../src/display/DynamicTable';
import { DateProperty } from '../../src/properties/DateProperty';
import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

jest.mock('flatpickr', () => {
    const mockInstance = { destroy: jest.fn(), setDate: jest.fn(), clear: jest.fn() };
    return jest.fn(() => mockInstance);
});

jest.mock('flatpickr/dist/l10n/fr.js', () => ({
    French: { locale: 'fr' }
}));

describe('DynamicTable - pas de quickSelect dans les cellules', () => {
    let vault: Vault;
    let dateProperty: DateProperty;

    class TestFile {
        async getPropertyValue(propertyName: string): Promise<any> {
            return propertyName === 'prochaineRelance' ? '2026-03-27' : null;
        }

        getProperty(propertyName: string): any {
            return propertyName === 'prochaineRelance' ? dateProperty : null;
        }

        getFile(): any {
            return {
                getName: (withExtension?: boolean) =>
                    withExtension ? 'Pers test.md' : 'Pers test',
                name: 'Pers test.md',
                basename: 'Pers test'
            };
        }

        getPath(): string {
            return 'test/Pers test.md';
        }

        getName(): string {
            return 'Pers test';
        }
    }

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
        dateProperty = new DateProperty('prochaineRelance', vault, [
            'next-week', '1-month', '6-month', 'delete'
        ]);
    });

    test('la cellule de table ne contient pas de quick-select-container', async () => {
        const file = new TestFile();
        const config = {
            columns: [
                { name: 'Prochaine relance', propertyName: 'prochaineRelance' }
            ]
        };
        const table = new DynamicTable([file as any], config, vault);
        await new Promise(resolve => setTimeout(resolve, 50));

        const tableEl = (table as any).table as HTMLElement;
        expect(tableEl.querySelector('td .quick-select-container')).toBeNull();
        // Le widget de la date, lui, est bien rendu dans la cellule
        expect(tableEl.querySelector('td .date-field-link')).toBeTruthy();
    });

    test('le display de la fiche garde ses boutons (getDisplay direct)', async () => {
        const mockClasse = {
            getPropertyValue: jest.fn().mockResolvedValue('2026-03-27'),
            updatePropertyValue: jest.fn().mockResolvedValue(undefined)
        };
        const display = await dateProperty.getDisplay(mockClasse, {}) as HTMLElement;
        expect(display.querySelector('.quick-select-container')).toBeTruthy();
        const buttons = display.querySelectorAll('.quick-select-container button');
        expect(buttons.length).toBe(4);
    });
});
