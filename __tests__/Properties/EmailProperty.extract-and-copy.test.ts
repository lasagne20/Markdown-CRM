/**
 * @jest-environment jsdom
 */

import { EmailProperty } from '../../src/properties/EmailProperty';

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
 * Bug réel : coller "Flora Dupont <flor@in.fr> Tél: 04 78..." dans le champ
 * email vidait la valeur (la regex testait la chaîne ENTIÈRE), et le clic
 * droit copiait "mailto:flor@in.fr" au lieu de l'adresse seule.
 */
describe('EmailProperty - extraction et copie', () => {
    let mockVault: any;
    let emailProperty: EmailProperty;

    beforeEach(() => {
        mockVault = {
            app: {
                vault: { getFiles: jest.fn(() => []) },
                setIcon: jest.fn(),
                sendNotice: jest.fn()
            }
        };
        emailProperty = new EmailProperty('email', mockVault);

        // Stub clipboard (absent de jsdom)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: jest.fn().mockResolvedValue(undefined) },
            configurable: true
        });
    });

    describe('validate : extrait le mail d un coller-coller quelconque', () => {
        it('garde un email simple', () => {
            expect(emailProperty.validate('flor@in.fr')).toBe('flor@in.fr');
        });

        it('extrait le mail d un texte avec nom et coordonnées', () => {
            expect(emailProperty.validate('Flora Dupont <flor@in.fr> Tél: 04 78 81 48 23'))
                .toBe('flor@in.fr');
        });

        it('extrait le mail d un collage multi-lignes', () => {
            expect(emailProperty.validate('Flora Dupont\nflor@in.fr\nContact direct'))
                .toBe('flor@in.fr');
        });

        it('extrait le PREMIER mail si plusieurs', () => {
            expect(emailProperty.validate('a: jean.dupont@in.fr ; b: flor@in.fr'))
                .toBe('jean.dupont@in.fr');
        });

        it('retire les chevrons et espaces autour', () => {
            expect(emailProperty.validate('<flor@in.fr>')).toBe('flor@in.fr');
        });

        it('renvoie une chaîne vide sans email', () => {
            expect(emailProperty.validate('pas de mail ici')).toBe('');
        });

        it('tolère null/undefined (champ YAML vide)', () => {
            expect(emailProperty.validate(null as any)).toBe('');
            expect(emailProperty.validate(undefined as any)).toBe('');
        });

        it('extrait le mail d un mailto: collé', () => {
            expect(emailProperty.validate('mailto:flor@in.fr')).toBe('flor@in.fr');
        });
    });

    describe('clic droit : copie l adresse seule, pas mailto:', () => {
        it('oncontextmenu copie l email brut dans le presse-papiers', () => {
            const link = emailProperty.createFieldLink('flor@in.fr') as HTMLAnchorElement;

            expect(link.href).toContain('mailto:flor@in.fr'); // le clic ouvre bien le client mail
            expect(link.textContent).toBe('flor@in.fr');

            const event = { preventDefault: jest.fn() } as any;
            (link as any).oncontextmenu(event);

            expect(event.preventDefault).toHaveBeenCalled();
            expect(navigator.clipboard.writeText).toHaveBeenCalledWith('flor@in.fr');
            expect(navigator.clipboard.writeText).not.toHaveBeenCalledWith('mailto:flor@in.fr');
        });
    });
});
