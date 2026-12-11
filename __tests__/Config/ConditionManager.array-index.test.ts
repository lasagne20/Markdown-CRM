import { ConditionManager, PropertyCondition } from '../../src/Config/ConditionManager';
import { Vault } from '../../src/vault/Vault';
import { Classe } from '../../src/vault/Classe';
import { MultiFileProperty } from '../../src/properties/MultiFileProperty';
import { mockApp } from '../utils/mocks';

/**
 * Indexation de tableau dans les chemins de conditions :
 * "postes[0].institution" — même syntaxe que les colonnes de table.
 * Cas d'usage : distinguer un délégué (premier poste = sa commune) du
 * staff d'une institution (premier poste = l'institution courante).
 */
describe('ConditionManager - Array indexing in condition paths', () => {
    let conditionManager: ConditionManager;
    let vault: Vault;
    let currentDoc: Classe;

    beforeEach(() => {
        const app = mockApp();
        vault = new Vault(app, { vaultPath: './test-vault' } as any);
        conditionManager = new ConditionManager();

        currentDoc = new Classe(vault);
        (currentDoc as any).name = 'TE 38';
        jest.spyOn(currentDoc, 'getName').mockReturnValue('TE 38');
        jest.spyOn(currentDoc, 'getPath').mockReturnValue('Instits/TE 38');
    });

    /**
     * Instance Personne dont la propriété "postes" (mockée) renvoie un
     * tableau d'objets { institution, poste }
     */
    function makePersonne(postes: any[]): Classe {
        const instance = new Classe(vault);
        (instance as any).name = 'Personne';
        const postesProperty = new MultiFileProperty('postes', vault, []);
        (instance as any).properties = [postesProperty];
        jest.spyOn(postesProperty, 'read').mockResolvedValue(postes);
        return instance;
    }

    test('notEquals current : vrai pour un délégué (premier poste = commune)', async () => {
        const delegue = makePersonne([
            { institution: '[[38150 - Anjou]]', poste: 'Élu' },
            { institution: '[[TE 38]]', poste: 'Délégué de territoire' }
        ]);

        const condition: PropertyCondition = {
            property: 'postes[0].institution',
            type: 'notEquals',
            value: 'current'
        };

        const result = await conditionManager.evaluateCondition(condition, delegue, currentDoc);
        expect(result).toBe(true);
    });

    test('notEquals current : faux pour le staff (premier poste = institution courante)', async () => {
        const staff = makePersonne([
            { institution: '[[TE 38]]', poste: 'Président' }
        ]);

        const condition: PropertyCondition = {
            property: 'postes[0].institution',
            type: 'notEquals',
            value: 'current'
        };

        const result = await conditionManager.evaluateCondition(condition, staff, currentDoc);
        expect(result).toBe(false);
    });

    test('equals avec une valeur littérale sur un élément indexé', async () => {
        const maire = makePersonne([
            { institution: '[[38150 - Anjou]]', poste: 'Maire' }
        ]);

        const condition: PropertyCondition = {
            property: 'postes[0].poste',
            type: 'equals',
            value: 'Maire'
        };

        const result = await conditionManager.evaluateCondition(condition, maire, currentDoc);
        expect(result).toBe(true);
    });

    test('index hors limites : valeur null (pas de crash)', async () => {
        const staff = makePersonne([
            { institution: '[[TE 38]]', poste: 'Président' }
        ]);

        const condition: PropertyCondition = {
            property: 'postes[3].institution',
            type: 'equals',
            value: 'current'
        };

        const result = await conditionManager.evaluateCondition(condition, staff, currentDoc);
        expect(result).toBe(false);
    });

    test('indexation sans sous-chemin : renvoie l\'élément lui-même', async () => {
        const personne = makePersonne([
            { institution: '[[TE 38]]', poste: 'Président' }
        ]);

        const condition: PropertyCondition = {
            property: 'postes[0]',
            type: 'isNotEmpty',
            value: ''
        };

        const result = await conditionManager.evaluateCondition(condition, personne, currentDoc);
        expect(result).toBe(true);
    });

    test('combiné avec contains : délégué passe, staff échoue (filtre Délégués)', async () => {
        const delegue = makePersonne([
            { institution: '[[38150 - Anjou]]', poste: 'Élu' },
            { institution: '[[TE 38]]', poste: 'Délégué de territoire' }
        ]);
        const staff = makePersonne([
            { institution: '[[TE 38]]', poste: 'Président' }
        ]);

        // NB : "postes contains current" (tableau d'objets brut) ne
        // matcherait pas un délégué — hasLinkToDocument ne teste que le
        // premier lien du JSON. Le pluck "postes.institution" teste
        // chaque institution du tableau.
        const conditions: PropertyCondition[] = [
            { property: 'postes.institution', type: 'contains', value: 'current' },
            { property: 'postes[0].institution', type: 'notEquals', value: 'current' }
        ];

        const delegueResults = await Promise.all(
            conditions.map(c => conditionManager.evaluateCondition(c, delegue, currentDoc))
        );
        const staffResults = await Promise.all(
            conditions.map(c => conditionManager.evaluateCondition(c, staff, currentDoc))
        );

        expect(delegueResults).toEqual([true, true]);
        expect(staffResults).toEqual([true, false]);
    });
});
