/**
 * IntegrationConfigLoader : charge et valide les configs d'intégration
 * depuis le dossier Config/Integrations/*.yaml du vault.
 *
 * La validation dépend de la capability : invoicing exige un jeu
 * d'opérations complet, llm exige une opération chat. Une config
 * incomplète est rejetée au chargement avec un message explicite.
 */

import * as yaml from 'js-yaml';
import { Vault } from '../vault/Vault';
import { IFile } from '../interfaces/IApp';
import { IntegrationConfig } from './interfaces/config';

/** Opérations requises par la capability invoicing */
const INVOICING_REQUIRED_OPERATIONS = [
    'customer.match',
    'customer.create',
    'quote.create',
    'quote.validate',
    'quote.pdf',
    'line.create'
];

export class IntegrationConfigLoader {
    constructor(private configPath: string, private vault: Vault) {}

    /**
     * Noms des intégrations disponibles (fichiers *.yaml du dossier).
     */
    async listNames(): Promise<string[]> {
        const files = await this.vault.app.listFiles();
        return files
            .filter((file: IFile) =>
                file.path.startsWith(this.configPath) && file.extension === 'yaml')
            .map((file: IFile) => file.basename);
    }

    /**
     * Charge la config d'un outil. Retourne null si introuvable.
     */
    async load(name: string): Promise<IntegrationConfig | null> {
        const files = await this.vault.app.listFiles();
        const file = files.find((f: IFile) =>
            f.path === `${this.configPath}/${name}.yaml` ||
            (f.path.startsWith(this.configPath) && f.basename === name && f.extension === 'yaml'));

        if (!file) { return null; }

        const content = await this.vault.app.readFile(file as IFile);
        if (!content) { return null; }

        const config = yaml.load(content) as IntegrationConfig;
        if (!config || !config.name || !config.type) {
            throw new Error(`Integration config ${name}: missing name or type`);
        }
        return config;
    }

    /**
     * Valide qu'une config couvre les opérations requises par sa capability.
     * Throws avec le nom de l'opération manquante.
     */
    validate(config: IntegrationConfig): void {
        if (config.type === 'invoicing') {
            for (const required of INVOICING_REQUIRED_OPERATIONS) {
                const [objectName, operationName] = required.split('.');
                const operations: any = config.operations || {};
                if (!operations[objectName] || !operations[objectName][operationName]) {
                    throw new Error(
                        `Integration ${config.name}: missing required operation ${required} for invoicing capability`
                    );
                }
            }
        } else if (config.type === 'llm') {
            if (!config.operations || !config.operations.chat) {
                throw new Error(
                    `Integration ${config.name}: missing required operation chat for llm capability`
                );
            }
        }
    }
}
