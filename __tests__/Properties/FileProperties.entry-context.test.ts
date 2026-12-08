import { MultiFileProperty } from '../../src/properties/MultiFileProperty';
import { FileProperty } from '../../src/properties/FileProperty';
import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

// Le contexte $entry doit être FIGÉ au rendu du champ, pas lu au clic :
// ObjectProperty pose (property as any).entryContext avant chaque
// fillDisplay d'entrée, mais l'instance de propriété est partagée entre
// toutes les entrées — au moment du clic, entryContext contient la
// DERNIÈRE entrée rendue. Le picker d'une entrée doit filtrer sur LE
// client de CETTE entrée (ex: contacts limités aux personnes du
// client de la même entrée dans Action.yaml).
describe('Propriétés de fichiers - contexte $entry figé au rendu', () => {
    let vault: Vault;
    let createValidationFunction: any;

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
        jest.spyOn(vault, 'getExtendedClasses').mockResolvedValue(['Personne']);
        (vault.app as any).selectMultipleFile.mockResolvedValue([]);
        (vault.app as any).selectFile.mockResolvedValue(null);
        createValidationFunction = jest.spyOn(vault.conditionManager, 'createValidationFunction');
    });

    test('MultiFileProperty : le + filtre sur l\'entrée rendue, pas la dernière rendue', async () => {
        const conditions: any[] = [
            { property: 'postes.institution', type: 'contains', value: '$entry.client' }
        ];
        const prop = new MultiFileProperty('contacts', vault, ['Personne'], { conditions });

        // ObjectProperty : entryContext posé avant le rendu de l'entrée 1
        (prop as any).entryContext = { client: '[[Ecole A]]' };
        const el1 = prop.fillDisplay([], async () => {}) as HTMLElement;

        // Rendu d'une deuxième entrée (même instance partagée)
        (prop as any).entryContext = { client: '[[Ecole B]]' };
        prop.fillDisplay([], async () => {});

        // Clic sur le + de l'entrée 1
        const button = el1.querySelector('.metadata-add-button-inline-small') as HTMLElement;
        expect(button).not.toBeNull();
        button.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        // Le picker reçoit l'entrée 1, pas la dernière entrée rendue
        expect(createValidationFunction).toHaveBeenCalledTimes(1);
        const [, , entryContext] = createValidationFunction.mock.calls[0];
        expect(entryContext).toEqual({ client: '[[Ecole A]]' });
    });

    test('FileProperty : l\'icône filtre sur l\'entrée rendue, pas la dernière rendue', async () => {
        const conditions: any[] = [
            { property: 'postes.institution', type: 'contains', value: '$entry.client' }
        ];
        const prop = new FileProperty('client', vault, ['Personne'], { conditions });
        (prop as any).static = false;

        // Entrée 1
        (prop as any).entryContext = { client: '[[Ecole A]]' };
        const el1 = prop.fillDisplay('[[Ecole A]]', async () => {}) as HTMLElement;

        // Rendu d'une deuxième entrée
        (prop as any).entryContext = { client: '[[Ecole B]]' };
        prop.fillDisplay('[[Ecole B]]', async () => {});

        // Clic sur l'icône de l'entrée 1
        const icon = el1.querySelector('.icon-container') as HTMLElement;
        expect(icon).not.toBeNull();
        icon.click();
        await new Promise(resolve => setTimeout(resolve, 20));

        expect(createValidationFunction).toHaveBeenCalledTimes(1);
        const [, , entryContext] = createValidationFunction.mock.calls[0];
        expect(entryContext).toEqual({ client: '[[Ecole A]]' });
    });

    test('addProperty sans contexte figé : repli sur entryContext de l\'instance', async () => {
        const conditions: any[] = [
            { property: 'postes.institution', type: 'contains', value: '$entry.client' }
        ];
        const prop = new MultiFileProperty('contacts', vault, ['Personne'], { conditions });
        (prop as any).entryContext = { client: '[[Ecole B]]' };

        await prop.addProperty([], async () => {}, document.createElement('div'));

        expect(createValidationFunction).toHaveBeenCalledTimes(1);
        const [, , entryContext] = createValidationFunction.mock.calls[0];
        expect(entryContext).toEqual({ client: '[[Ecole B]]' });
    });
});
