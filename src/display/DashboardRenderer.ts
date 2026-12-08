import * as yaml from 'js-yaml';
import { DisplayRenderer } from './DisplayRenderer';
import { Vault } from '../vault/Vault';
import { DisplayItem } from '../Config/interfaces';

/**
 * Rendu des blocs "crm-display" : YAML libre au même format que
 * display.items des configs de classe, rendu dans n'importe quel fichier
 * .md sans fichier courant (dashboards type "Listes contacts.md").
 *
 * Différences avec le display d'une Classe :
 * - pas de contexte : les items property/$current n'ont pas de sens ici
 *   (ils sont ignorés avec un warning) ;
 * - table, circle, number, line, column, tabs, fold fonctionnent tels
 *   quels : ils interrogent la Vault via source.class/conditions.
 */
export class DashboardRenderer {
    private vault: Vault;

    constructor(vault: Vault) {
        this.vault = vault;
    }

    /**
     * Parse le YAML du bloc et rend ses items dans container.
     * Accepte "items: [...]" ou une liste YAML directe ("- type: ...").
     * Une erreur YAML ou de rendu s'affiche dans le bloc au lieu de
     * casser la vue markdown entière.
     */
    async render(container: HTMLElement, yamlSource: string): Promise<void> {
        let config: any;
        try {
            config = yaml.load(yamlSource);
        } catch (error) {
            container.appendChild(this.createError(`YAML invalide : ${(error as Error).message}`));
            return;
        }

        let items: DisplayItem[];
        if (Array.isArray(config)) {
            items = config as DisplayItem[];
        } else if (config && Array.isArray(config.items)) {
            items = config.items as DisplayItem[];
        } else {
            container.appendChild(this.createError(
                'le bloc doit contenir une liste "items:" (ou être une liste directe d\'items)'
            ));
            return;
        }

        const renderer = new DisplayRenderer(this.vault, {}, {}, undefined, { inline: true });
        try {
            await renderer.renderDisplayItems(container, items);
        } catch (error) {
            console.error('crm-display: erreur de rendu', error);
            container.appendChild(this.createError(`erreur de rendu : ${(error as Error).message}`));
        }
    }

    private createError(message: string): HTMLElement {
        const div = document.createElement('div');
        div.className = 'crm-dashboard-error';
        div.textContent = `crm-display : ${message}`;
        return div;
    }
}
