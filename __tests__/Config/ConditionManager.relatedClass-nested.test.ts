/**
 * @jest-environment jsdom
 *
 * Bug réel (bloc crm-display "Listes contacts.md", 0 résultats) : la
 * condition relatedClass incoming ne trouvait AUCUN lien vers les
 * Personnes car leurs références vivent dans des propriétés imbriquées
 * d'ObjectProperty (clients.contacts, financeurs.contacts). Le code
 * faisait nested.read(instance) -> getPropertyValue('contacts') -> la clé
 * top-level "contacts" n'existe pas dans le frontmatter (la valeur est
 * dans clients: [{client, contacts}]) -> undefined -> aucun lien -> 0
 * résultat silencieux.
 */

import { ConditionManager, RelatedClassCondition } from '../../src/Config/ConditionManager';
import { Vault } from '../../src/vault/Vault';
import { Classe } from '../../src/vault/Classe';
import { MultiFileProperty } from '../../src/properties/MultiFileProperty';
import { Property } from '../../src/properties/Property';
import { mockApp } from '../utils/mocks';

// ObjectProperty factice : type object avec propriétés imbriquées
const makeObjectProperty = (name: string, nestedNames: string[]) => ({
    name,
    type: 'object',
    properties: Object.fromEntries(
        nestedNames.map(n => [n, { name: n, type: n === 'client' ? 'file' : 'multiFile' }])
    ),
    read: jest.fn()
} as any);

describe('ConditionManager - relatedClass avec propriétés imbriquées (clients.contacts)', () => {
    let conditionManager: ConditionManager;
    let vault: Vault;

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
        conditionManager = new ConditionManager(vault);
    });

    const makeAction = (etat: string, clients: any[]) => {
        const action = new Classe(vault);
        (action as any).name = `Action ${etat}`;
        const clientsProperty = makeObjectProperty('clients', ['client', 'contacts']);
        clientsProperty.read.mockResolvedValue(clients);
        const etatProperty = new Property('etat', vault);
        jest.spyOn(etatProperty, 'read').mockResolvedValue(etat);
        (action as any).properties = [clientsProperty, etatProperty];
        (action as any).getAllProperties = () => ({ clients: clientsProperty, etat: etatProperty });
        jest.spyOn(action, 'getClassName').mockReturnValue('Action');
        jest.spyOn(action, 'getPropertyValue').mockImplementation(async (p: string) =>
            p === 'etat' ? etat : p === 'clients' ? clients : undefined);
        return action;
    };

    const makePersonne = (name: string) => {
        const personne = new Classe(vault);
        (personne as any).name = name;
        jest.spyOn(personne, 'getName').mockReturnValue(name);
        jest.spyOn(personne, 'getPath').mockReturnValue(`Personnes/${name}.md`);
        return personne;
    };

    test('incoming : une personne référencée dans clients.contacts est trouvée', async () => {
        const actionPayee = makeAction('Payé', [
            { client: '[[CSC Malraux]]', contacts: '[[Alice]]' }
        ]);
        const alice = makePersonne('Alice');

        vault.getClassInstances = jest.fn().mockResolvedValue([actionPayee]);

        const condition: RelatedClassCondition = {
            conditionType: 'relatedClass',
            relatedClass: 'Action',
            linkDirection: 'incoming',
            conditions: [
                { property: 'etat', type: 'equalsAny', values: ['Payé', 'Facturé', 'Réalisé'] }
            ]
        };

        const result = await conditionManager.evaluateCondition(condition, alice as any);
        expect(result).toBe(true);
    });

    test('incoming : le filtre etat exclut les actions non réalisées', async () => {
        const actionEnAttente = makeAction('En attente', [
            { client: '[[CSC Malraux]]', contacts: '[[Alice]]' }
        ]);
        const alice = makePersonne('Alice');

        vault.getClassInstances = jest.fn().mockResolvedValue([actionEnAttente]);

        const condition: RelatedClassCondition = {
            conditionType: 'relatedClass',
            relatedClass: 'Action',
            linkDirection: 'incoming',
            conditions: [
                { property: 'etat', type: 'equalsAny', values: ['Payé', 'Facturé', 'Réalisé'] }
            ]
        };

        const result = await conditionManager.evaluateCondition(condition, alice as any);
        expect(result).toBe(false);
    });

    test('incoming : une personne NON référencée reste exclue', async () => {
        const action = makeAction('Payé', [
            { client: '[[CSC Malraux]]', contacts: '[[Alice]]' }
        ]);
        const bob = makePersonne('Bob');

        vault.getClassInstances = jest.fn().mockResolvedValue([action]);

        const condition: RelatedClassCondition = {
            conditionType: 'relatedClass',
            relatedClass: 'Action',
            linkDirection: 'incoming',
            conditions: []
        };

        const result = await conditionManager.evaluateCondition(condition, bob as any);
        expect(result).toBe(false);
    });

    test('incoming : valeur ObjectProperty en chaîne JSON (frontmatter) acceptée', async () => {
        const rawJson = JSON.stringify([{ client: '[[CSC Malraux]]', contacts: '[[Alice]]' }]);
        const action = makeAction('Payé', rawJson);
        const alice = makePersonne('Alice');

        vault.getClassInstances = jest.fn().mockResolvedValue([action]);

        const condition: RelatedClassCondition = {
            conditionType: 'relatedClass',
            relatedClass: 'Action',
            linkDirection: 'incoming',
            conditions: []
        };

        const result = await conditionManager.evaluateCondition(condition, alice as any);
        expect(result).toBe(true);
    });

    test('outgoing : liens imbriqués résolus (instance avec postes.institution)', async () => {
        // Personne dont les postes (ObjectProperty) pointent vers une Institution
        const personne = makePersonne('Alice');
        const postesProperty = makeObjectProperty('postes', ['institution']);
        postesProperty.read.mockResolvedValue([{ institution: '[[CSC Malraux]]' }]);
        (personne as any).getAllProperties = () => ({ postes: postesProperty });

        const institution = new Classe(vault);
        (institution as any).name = 'CSC Malraux';
        jest.spyOn(institution, 'getClassName').mockReturnValue('Institution');

        vault.getFromLink = jest.fn().mockResolvedValue(institution);

        const condition: RelatedClassCondition = {
            conditionType: 'relatedClass',
            relatedClass: 'Institution',
            linkDirection: 'outgoing',
            conditions: []
        };

        const result = await conditionManager.evaluateCondition(condition, personne as any);
        expect(result).toBe(true);
        expect(vault.getFromLink).toHaveBeenCalledWith('[[CSC Malraux]]');
    });
});
