/**
 * @jest-environment jsdom
 */

import { SelectProperty } from '../../src/properties/SelectProperty';

// Mock App module
jest.mock('../../src/vault/Utils', () => ({
    setIcon: jest.fn(),
    sendNotice: jest.fn(),
    Notice: jest.fn()
}));

// Mock Vault
jest.mock('../../src/vault/Vault', () => ({
    Vault: jest.fn()
}));

/**
 * Bug réel (AURA.md) : le fichier Lieu avait type: "Région" (avec accent)
 * alors que l'option configurée est "Region" (sans accent). Aucune option
 * ne correspondait → le navigateur affichait la PREMIÈRE option ("Commune")
 * et l'utilisateur pouvait écraser la vraie valeur sans le savoir. La
 * valeur stockée inconnue doit être affichée telle quelle.
 */
describe('SelectProperty - valeur inconnue des options', () => {
    let mockVault: any;
    let selectProperty: SelectProperty;

    beforeEach(() => {
        mockVault = {
            app: {
                setIcon: jest.fn(),
                sendNotice: jest.fn()
            }
        };
        selectProperty = new SelectProperty('type', mockVault, [
            { name: 'Commune', color: 'blue' },
            { name: 'Departement', color: 'green' },
            { name: 'Region', color: 'red' },
            { name: 'Pays', color: 'yellow' }
        ]);
    });

    it('affiche la valeur inconnue (ex Région) au lieu de retomber sur la première option', () => {
        const select = selectProperty.createSelectWidget('Région', jest.fn());

        // La valeur affichée est la valeur STOCKÉE, pas "Commune"
        expect(select.value).toBe('Région');
        const selected = select.selectedOptions[0];
        expect(selected?.textContent).toBe('Région');
        // Marquée comme valeur non configurée (style distingué)
        expect(selected?.classList.contains('select-unknown-value')).toBe(true);
    });

    it('sélectionne l option correspondante quand la valeur est connue', () => {
        const select = selectProperty.createSelectWidget('Region', jest.fn());

        expect(select.value).toBe('Region');
        expect(select.selectedOptions[0]?.classList.contains('select-unknown-value')).toBe(false);
    });

    it('sans valeur, garde le comportement existant (première option affichée, rien persisté)', () => {
        const select = selectProperty.createSelectWidget('', jest.fn());

        expect(select.value).toBe('Commune');
        expect(select.options.length).toBe(4); // pas d'option fantôme
    });
});
