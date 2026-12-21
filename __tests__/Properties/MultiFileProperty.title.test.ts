/**
 * @jest-environment jsdom
 *
 * MultiFileProperty rendait son propre DOM (chips + bouton "+") sans
 * jamais afficher le titre : ni le `title` de la config propriété, ni
 * celui de l'item display (`- type: property / title: ...`) qui
 * remplace normalement le titre de config via getDisplay.
 */
import { MultiFileProperty } from '../../src/properties/MultiFileProperty';
import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

describe('MultiFileProperty - rendu du titre', () => {
    let vault: Vault;

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
    });

    test('affiche le title de la config au-dessus des chips', () => {
        const prop = new MultiFileProperty('equipe', vault, ['Personne'], {
            title: 'Équipe'
        });

        const el = prop.fillDisplay([], jest.fn()) as HTMLElement;

        const title = el.querySelector('.metadata-title');
        expect(title).not.toBeNull();
        expect((title as HTMLElement).textContent).toBe('Équipe');
    });

    test('affiche le titre posé par getDisplay (item display) en priorité', () => {
        const prop = new MultiFileProperty('equipe', vault, ['Personne'], {
            title: 'Équipe'
        });
        // Ce que fait Property.getDisplay quand l'item display fournit un title
        (prop as any).title = 'Équipe du projet';

        const el = prop.fillDisplay([], jest.fn()) as HTMLElement;

        const title = el.querySelector('.metadata-title') as HTMLElement;
        expect(title.textContent).toBe('Équipe du projet');
    });

    test('sans titre : aucun élément metadata-title', () => {
        const prop = new MultiFileProperty('equipe', vault, ['Personne']);

        const el = prop.fillDisplay([], jest.fn()) as HTMLElement;

        expect(el.querySelector('.metadata-title')).toBeNull();
    });
});
