/**
 * @jest-environment jsdom
 *
 * QuickSelect de DateProperty : boutons de sélection rapide sous la date.
 *
 * Nouvelles options : "1-month", "6-month" (bornées au dernier jour du
 * mois cible — 31 janvier + 1 mois = 28 février) et "delete" qui VIDE
 * la date (update(""), lien masqué, champ de saisie affiché). Les
 * boutons portent un libellé lisible en plus de l'icône.
 */

import { DateProperty } from '../../src/properties/DateProperty';
import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

jest.mock('flatpickr', () => {
    const mockInstance = { destroy: jest.fn(), setDate: jest.fn(), clear: jest.fn() };
    const mockFlatpickr = jest.fn((element, options) => {
        (element as any).flatpickrOptions = options;
        return mockInstance;
    });
    return mockFlatpickr;
});

jest.mock('flatpickr/dist/l10n/fr.js', () => ({
    French: { locale: 'fr' }
}));

describe('DateProperty - quickSelect (semaine suivante, 1 mois, 6 mois, supprimer)', () => {
    let vault: Vault;
    let mockClasse: any;
    let property: DateProperty;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-01-31T10:00:00'));
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
        mockClasse = {
            getPropertyValue: jest.fn().mockResolvedValue('2026-01-15'),
            updatePropertyValue: jest.fn().mockResolvedValue(undefined)
        };
        property = new DateProperty('prochaineRelance', vault, [
            'next-week', '1-month', '6-month', 'delete'
        ]);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    const getButtons = async (): Promise<HTMLElement[]> => {
        const display = await property.getDisplay(mockClasse, {}) as HTMLElement;
        return Array.from(
            display.querySelectorAll('.quick-select-container button')
        ) as HTMLElement[];
    };

    test('les 4 boutons sont rendus en icône seule, libellé en tooltip', async () => {
        const buttons = await getButtons();
        expect(buttons).toHaveLength(4);
        expect(buttons[0].title).toBe('Semaine suivante');
        expect(buttons[1].title).toBe('1 mois');
        expect(buttons[2].title).toBe('6 mois');
        expect(buttons[3].title).toBe('Supprimer');
        // Icône seule, pas de libellé textuel (le mock setIcon injecte
        // "[calendar-clock]" ; Obsidian réel y met un SVG sans texte)
        expect(buttons[0].textContent).not.toContain('Semaine suivante');
        expect(buttons[0].textContent).toContain('[calendar-clock]');
        expect(buttons[3].textContent).toContain('[trash-2]');
    });

    test('semaine suivante : aujourd\'hui + 7 jours', async () => {
        const buttons = await getButtons();
        buttons[0].click();
        await Promise.resolve();
        expect(mockClasse.updatePropertyValue).toHaveBeenCalledWith(
            'prochaineRelance', '2026-02-07'
        );
    });

    test('1 mois : borné au dernier jour du mois cible (31/01 -> 28/02)', async () => {
        const buttons = await getButtons();
        buttons[1].click();
        await Promise.resolve();
        expect(mockClasse.updatePropertyValue).toHaveBeenCalledWith(
            'prochaineRelance', '2026-02-28'
        );
    });

    test('6 mois : 31/01 -> 31/07', async () => {
        const buttons = await getButtons();
        buttons[2].click();
        await Promise.resolve();
        expect(mockClasse.updatePropertyValue).toHaveBeenCalledWith(
            'prochaineRelance', '2026-07-31'
        );
    });

    test('supprimer : vide la date et affiche le champ de saisie', async () => {
        const display = await property.getDisplay(mockClasse, {}) as HTMLElement;
        const link = display.querySelector('.date-field-link') as HTMLElement;
        const input = display.querySelector('.field-input') as HTMLElement;
        const deleteButton = Array.from(
            display.querySelectorAll('.quick-select-container button')
        ).pop() as HTMLElement;

        deleteButton.click();
        // Le handler est async (await update) : vider la file de
        // microtasks avant de vérifier l'état du DOM
        for (let i = 0; i < 5; i++) { await Promise.resolve(); }

        expect(mockClasse.updatePropertyValue).toHaveBeenCalledWith('prochaineRelance', '');
        expect(input.style.display).toBe('block');
        expect(link.style.display).toBe('none');
    });
});
