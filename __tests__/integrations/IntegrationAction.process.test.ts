/**
 * IntegrationAction : action de process générique qui délègue à une
 * intégration configurée (tool + flow + with), depuis n'importe quelle
 * classe YAML. Exemples : GenerateQuote (invoicing), SummarizeAction (llm).
 *
 * L'IntegrationManager est injecté via vault.integrationManager
 * (le transport HTTP vit côté plugin, pas dans la lib).
 */

import { ProcessManager } from '../../src/Config/ProcessManager';
import { ConditionManager } from '../../src/Config/ConditionManager';

describe('ProcessManager - IntegrationAction', () => {
    let mockApp: any;
    let mockVault: any;
    let processManager: ProcessManager;
    let instance: any;
    let integrationManager: { executeFlow: jest.Mock };

    beforeEach(() => {
        mockApp = {
            getVaultPath: jest.fn().mockReturnValue('/vault'),
            getName: jest.fn().mockReturnValue('TestVault'),
            listFiles: jest.fn().mockResolvedValue([]),
            setIcon: jest.fn()
        };

        integrationManager = { executeFlow: jest.fn().mockResolvedValue({}) };

        mockVault = {
            app: mockApp,
            conditionManager: new ConditionManager(mockVault as any),
            getDynamicClassFactory: jest.fn().mockReturnValue(null),
            integrationManager
        };

        processManager = new ProcessManager(mockVault as any);

        instance = {
            getPropertyValue: jest.fn().mockResolvedValue('[[Mairie de Grenoble]]'),
            updatePropertyValue: jest.fn().mockResolvedValue(undefined)
        };
    });

    it('exécute le flow de l outil avec les paramètres du process', async () => {
        integrationManager.executeFlow.mockResolvedValue({
            quote: { id: 77, status: 'draft' },
            customer: { id: 42 }
        });

        const process = {
            name: 'GenerateQuote',
            description: 'Generate a quote in the invoicing tool',
            triggers: ['onButton' as any],
            conditions: [],
            actions: [
                {
                    type: 'IntegrationAction' as const,
                    tool: 'IpaidThat',
                    flow: 'generateQuote',
                    with: { customer: 'institution' }
                }
            ]
        };

        await processManager.execute(process as any, instance);

        expect(integrationManager.executeFlow).toHaveBeenCalledWith('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: 'institution' }
        });
    });

    it('assign le résultat à une propriété quand assign est défini (llm chat)', async () => {
        integrationManager.executeFlow.mockResolvedValue('Résumé généré');

        const process = {
            name: 'SummarizeAction',
            description: 'Summarize the action with the LLM tool',
            triggers: ['onButton' as any],
            conditions: [],
            actions: [
                {
                    type: 'IntegrationAction' as const,
                    tool: 'Ollama',
                    flow: 'chat',
                    with: { prompt: 'Résume : {nom}' },
                    assign: 'resume'
                }
            ]
        };

        await processManager.execute(process as any, instance);

        expect(integrationManager.executeFlow).toHaveBeenCalledWith('Ollama', 'chat', {
            instance,
            with: { prompt: 'Résume : {nom}' }
        });
        expect(instance.updatePropertyValue).toHaveBeenCalledWith('resume', 'Résumé généré');
    });

    it('n assigne rien si le résultat est null', async () => {
        integrationManager.executeFlow.mockResolvedValue(null);

        const process = {
            name: 'Chat',
            triggers: ['onButton' as any],
            conditions: [],
            actions: [
                { type: 'IntegrationAction' as const, tool: 'Ollama', flow: 'chat', assign: 'resume' }
            ]
        };

        await processManager.execute(process as any, instance);
        expect(instance.updatePropertyValue).not.toHaveBeenCalled();
    });

    it('échoue proprement sans IntegrationManager injecté (warning, pas de crash)', async () => {
        delete (mockVault as any).integrationManager;

        const process = {
            name: 'GenerateQuote',
            triggers: ['onButton' as any],
            conditions: [],
            actions: [
                { type: 'IntegrationAction' as const, tool: 'IpaidThat', flow: 'generateQuote' }
            ]
        };

        await expect(processManager.execute(process as any, instance)).resolves.toBeUndefined();
    });
});

describe('ProcessManager - IntegrationAction avec contexte d entrée (entryButtons)', () => {
    let mockVault: any;
    let processManager: ProcessManager;
    let instance: any;
    let integrationManager: { executeFlow: jest.Mock };

    beforeEach(() => {
        const mockApp: any = {
            getVaultPath: jest.fn().mockReturnValue('/vault'),
            getName: jest.fn().mockReturnValue('TestVault'),
            listFiles: jest.fn().mockResolvedValue([]),
            setIcon: jest.fn()
        };

        integrationManager = { executeFlow: jest.fn().mockResolvedValue({}) };

        mockVault = {
            app: mockApp,
            conditionManager: new ConditionManager(mockApp as any),
            getDynamicClassFactory: jest.fn().mockReturnValue(null),
            integrationManager
        };

        processManager = new ProcessManager(mockVault as any);

        instance = {
            getPropertyValue: jest.fn().mockResolvedValue('[[Mairie de Grenoble]]'),
            updatePropertyValue: jest.fn().mockResolvedValue(undefined)
        };
    });

    it('résout {entry.financeur} avec l entrée cliquée et passe writeBack au flow', async () => {
        const process = {
            name: 'GenerateQuote',
            description: 'Generate a quote for the financeur of the clicked row',
            triggers: ['onButton' as any],
            conditions: [],
            actions: [
                {
                    type: 'IntegrationAction' as const,
                    tool: 'IpaidThat',
                    flow: 'generateQuote',
                    with: { customer: '{entry.financeur}' },
                    writeBack: [
                        { property: 'financeurs', entryMatch: 'financeur', amountField: 'montant', amount: '{quote.subtotal}' },
                        { property: 'partenariats', entryMatch: 'firstEmpty', amountField: 'montant', amount: '{quote.subtotal_without_global_discount - quote.subtotal}' }
                    ]
                }
            ]
        };

        await processManager.execute(
            process as any, instance,
            { financeur: '[[TE38]]', montant: '' }
        );

        expect(integrationManager.executeFlow).toHaveBeenCalledWith('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: '[[TE38]]' },
            writeBack: [
                { property: 'financeurs', entryMatch: 'financeur', amountField: 'montant', amount: '{quote.subtotal}' },
                { property: 'partenariats', entryMatch: 'firstEmpty', amountField: 'montant', amount: '{quote.subtotal_without_global_discount - quote.subtotal}' }
            ]
        });
    });

    it('sans entryContext, {entry.x} résout en chaîne vide (bouton global)', async () => {
        const process = {
            name: 'GenerateQuote',
            triggers: ['onButton' as any],
            conditions: [],
            actions: [
                {
                    type: 'IntegrationAction' as const,
                    tool: 'IpaidThat',
                    flow: 'generateQuote',
                    with: { customer: 'financeurs.financeur' }
                }
            ]
        };

        await processManager.execute(process as any, instance);

        expect(integrationManager.executeFlow).toHaveBeenCalledWith('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: 'financeurs.financeur' }
        });
    });
});
