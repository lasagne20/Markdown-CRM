/**
 * @jest-environment jsdom
 *
 * Condition currentLink : l'instance est-elle listée dans une propriété
 * (éventuellement imbriquée, ex: "clients.contacts") de la fiche
 * COURANTE ? Miroir du directLink — sert à résoudre les personnes des
 * clients/financeurs d'une action dans la timeline "Personnes en lien".
 */
import { Vault } from '../../src/vault/Vault';
import { Classe } from '../../src/vault/Classe';
import { ObjectProperty } from '../../src/properties/ObjectProperty';
import { FileProperty } from '../../src/properties/FileProperty';
import { MultiFileProperty } from '../../src/properties/MultiFileProperty';
import { ConditionManager } from '../../src/Config/ConditionManager';
import { mockApp } from '../utils/mocks';

const makePerson = (name: string): any => ({
    getName: () => name,
    getPath: () => `Pers/${name}.md`
});

describe('ConditionManager - currentLink', () => {
    let vault: Vault;
    let cm: ConditionManager;
    let action: Classe;

    beforeEach(async () => {
        const app = mockApp();
        app.getMetadata.mockResolvedValue({
            classe: 'Action',
            clients: [
                { client: '[[Combodo]]', contacts: ['[[Alain Maffet]]', '[[Catherine Trotton]]'] },
                { client: '[[Ecole A]]', contacts: [] }
            ],
            financeurs: [
                { financeur: '[[Conseil général]]', contacts: ['[[Julien Deniaud]]'] }
            ]
        });
        vault = new Vault(app, { vaultPath: './test-vault' } as any);
        cm = new ConditionManager(vault as any);

        // Action avec clients/financeurs comme dans le vrai vault
        const clients = new ObjectProperty('clients', vault, {
            client: new FileProperty('client', vault, ['Institution'], {}),
            contacts: new MultiFileProperty('contacts', vault, ['Personne'], {})
        });
        const financeurs = new ObjectProperty('financeurs', vault, {
            financeur: new FileProperty('financeur', vault, ['Institution'], {}),
            contacts: new MultiFileProperty('contacts', vault, ['Personne'], {})
        });
        action = new Classe(vault, { path: 'Actions/Action X.md', name: 'Action X.md', basename: 'Action X' } as any);
        (action as any).properties = [clients, financeurs];
    });

    test('personne listée dans clients.contacts : true', async () => {
        const result = await cm.evaluateCondition(
            { conditionType: 'currentLink', linkProperty: 'clients.contacts' } as any,
            makePerson('Alain Maffet'),
            action
        );
        expect(result).toBe(true);
    });

    test('personne listée dans financeurs.contacts : true (chemin différent)', async () => {
        const result = await cm.evaluateCondition(
            { conditionType: 'currentLink', linkProperty: 'financeurs.contacts' } as any,
            makePerson('Julien Deniaud'),
            action
        );
        expect(result).toBe(true);
    });

    test('personne absente des contacts : false', async () => {
        const result = await cm.evaluateCondition(
            { conditionType: 'currentLink', linkProperty: 'clients.contacts' } as any,
            makePerson('Personne Inconnue'),
            action
        );
        expect(result).toBe(false);
    });

    test('groupe OU (clients.contacts OU financeurs.contacts) : une seule branche suffit', async () => {
        const validation = cm.createHierarchicalValidationFunction(
            {
                operator: 'OR',
                conditions: [],
                groups: [
                    { conditions: [{ conditionType: 'currentLink', linkProperty: 'clients.contacts' } as any] },
                    { conditions: [{ conditionType: 'currentLink', linkProperty: 'financeurs.contacts' } as any] }
                ]
            },
            action
        );
        expect(await validation(makePerson('Alain Maffet'))).toBe(true);
        expect(await validation(makePerson('Julien Deniaud'))).toBe(true);
        expect(await validation(makePerson('Personne Inconnue'))).toBe(false);
    });

    test('not : inverse le résultat', async () => {
        const result = await cm.evaluateCondition(
            { conditionType: 'currentLink', linkProperty: 'clients.contacts', not: true } as any,
            makePerson('Alain Maffet'),
            action
        );
        expect(result).toBe(false);
    });

    test('sans currentDocument : false (warn)', async () => {
        const result = await cm.evaluateCondition(
            { conditionType: 'currentLink', linkProperty: 'clients.contacts' } as any,
            makePerson('Alain Maffet')
        );
        expect(result).toBe(false);
    });
});
