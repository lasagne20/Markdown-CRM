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
