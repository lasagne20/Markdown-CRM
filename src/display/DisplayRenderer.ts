import { DisplayItem, NumberDisplayItem, MapDisplayItem } from '../Config/interfaces';
import { Property } from '../properties/Property';
import { Vault } from '../vault/Vault';
import { Classe } from '../vault/Classe';
import { addFold } from '../utils/Utils';
import { DynamicTable } from './DynamicTable';
import { NumberDisplay } from './NumberDisplay';
import { DynamicMap } from './DynamicMap';
import { TimelineDisplay, TimelineItem } from './TimelineDisplay';
import { CircleDisplay, CircleSegment } from './CircleDisplay';
import { AgendaDisplay } from './AgendaDisplay';
import { KanbanDisplay } from './KanbanDisplay';
import { PropertyNavigator } from '../utils/PropertyNavigator';
import { ConditionManager } from '../Config/ConditionManager';
import { FormulaProperty } from '../properties/FormulaProperty';

/**
 * Utility class for rendering display configurations
 * Used by both ClassConfigManager and ObjectProperty
 */
export class DisplayRenderer {
    private vault: Vault;
    private properties: { [key: string]: Property };
    private context: any; // The Classe instance or object data
    private updateCallback?: (propertyName: string, value: any) => Promise<void>;
    private propertyNavigator: PropertyNavigator;
    /**
     * Widgets of computed properties (derived or formula) rendered for the
     * context Classe, with the source properties they depend on. When a
     * source property changes, only these widgets are re-rendered.
     */
    private trackedWidgets: { item: any; element: HTMLElement; dependencies: string[] }[] = [];
    private subscribedToPropertyChanges = false;

    constructor(
        vault: Vault,
        properties: { [key: string]: Property },
        context: any,
        updateCallback?: (propertyName: string, value: any) => Promise<void>,
        options?: { inline?: boolean }
    ) {
        this.vault = vault;
        this.properties = properties;
        this.context = context;
        this.updateCallback = updateCallback;
        this.inline = options?.inline ?? false;
        this.propertyNavigator = new PropertyNavigator(vault, context, properties, updateCallback);
    }

    /**
     * Rendu d'un bloc crm-display inline (note libre) : true = les tables
     * affichent un bouton d'export CSV visible ; sur les fiches (false),
     * l'export se fait au clic droit sur la table.
     */
    private inline: boolean;

    async renderDisplayItems(container: HTMLElement, items: DisplayItem[]): Promise<void> {
        this.subscribeToPropertyChanges();
        const work = async () => {
            for (const item of items) {
                // Évaluer les conditions avant de rendre l'item
                if (item.conditions && item.conditions.length > 0) {
                    const conditionsMet = await this.evaluateConditions(item.conditions);
                    if (!conditionsMet) {
                        continue; // Skip cet item si les conditions ne sont pas remplies
                    }
                }

                const element = await this.renderDisplayItem(item);
                if (element) {
                    container.appendChild(element);
                }
            }
        };

        // Read scope : pendant ce rendu, listFiles/getFromLink servent depuis
        // un snapshot partagé (mort à la fin du rendu - cf Vault.withReadScope)
        if (typeof (this.vault as any).withReadScope === 'function') {
            return await (this.vault as any).withReadScope(work);
        }
        return await work();
    }

    /**
     * Évalue les conditions pour déterminer si un item doit être affiché
     */
    private async evaluateConditions(conditions: any[]): Promise<boolean> {
        const conditionManager = new ConditionManager(this.vault);
        
        // Si le context est une instance de Classe, l'utiliser directement
        if (this.context && typeof this.context.getProperty === 'function') {
            return await conditionManager.evaluateConditions(conditions, this.context);
        }
        
        // Sinon, créer un objet mock pour l'évaluation
        const mockInstance = {
            getProperty: (name: string) => ({
                read: async () => this.context[name]
            })
        };
        
        return await conditionManager.evaluateConditions(conditions, mockInstance as any);
    }

    private async renderDisplayItem(item: DisplayItem): Promise<HTMLElement | null> {
        switch (item.type) {
            case 'property':
                return await this.renderProperty(item);
            
            case 'button':
                return this.renderButton(item);
            
            case 'line':
            case 'column':
                return await this.renderContainer(item);
            
            case 'tabs':
                return await this.renderTabs(item);
            
            case 'fold':
                return await this.renderFold(item);
            
            case 'table':
                return await this.renderTable(item, this.context);
            
            case 'number':
                return await this.renderNumber(item);
            
            case 'map':
                return await this.renderMap(item);

            case 'timeline':
                return await this.renderTimeline(item as unknown as TimelineItem);

            case 'dataTable':
                return await this.renderDataTable(item);

            case 'circle':
                return await this.renderCircle(item as any);

            case 'agenda':
                return await this.renderAgenda(item as any);

            case 'kanban':
                return await this.renderKanban(item as any);

            default:
                console.warn(`Unknown display item type: ${(item as any).type}`);
                return null;
        }
    }

    public async renderProperty(item: any): Promise<HTMLElement | null> {
        // Handle complex property paths (with dots or brackets) directly
        if (item.name.includes('.') || item.name.includes('[')) {
            return await this.renderFormulaProperty(item);
        }
        
        const property = this.properties[item.name];
        if (!property) {
            console.warn(`Property not found: ${item.name}`);
            return null;
        }
        
        // For ObjectProperty context (array of objects), get value from context
        let value: any;
        if (Array.isArray(this.context)) {
            // Context is object data from ObjectProperty
            value = this.context[0]?.[item.name];
        } else {
            // Context is a Classe instance
            value = this.context.getValue ? await this.context.getValue(property.name) : undefined;
        }

        // Create update callback for this specific property
        const updateFn = this.updateCallback 
            ? async (newValue: any) => await this.updateCallback!(property.name, newValue)
            : async (newValue: any) => {
                if (this.context.updateValue) {
                    await this.context.updateValue(property.name, newValue);
                }
            };

        // For Classe context, use getDisplay with configuration from item
        let result: HTMLElement | null;
        if (this.context.getProperties) {
            // Cast args to any to support ObjectProperty's extended parameters (display, displayContainer, appendFirst)
            const args: any = {
                title: item.title, 
                staticMode: item.static,
                display: item.display,
                displayContainer: item.displayContainer,
                appendFirst: item.appendFirst
            };
            result = await property.getDisplay(this.context, args);
        } else {
            // For ObjectProperty context, use fillDisplay directly
            // Apply display, displayContainer and appendFirst temporarily for fillDisplay
            const originalDisplay = (property as any).display;
            const originalDisplayContainer = (property as any).displayContainer;
            const originalAppendFirst = (property as any).appendFirst;
            
            try {
                if (item.display !== undefined) {
                    (property as any).display = item.display;
                }
                if (item.displayContainer !== undefined) {
                    (property as any).displayContainer = item.displayContainer;
                }
                if (item.appendFirst !== undefined) {
                    (property as any).appendFirst = item.appendFirst;
                }
                
                result = property.fillDisplay(value, updateFn);
            } finally {
                // Don't restore - keep modifications for async rendering
                // (property as any).display = originalDisplay;
                // (property as any).displayContainer = originalDisplayContainer;
                // (property as any).appendFirst = originalAppendFirst;
            }
        }

        if (this.subscribedToPropertyChanges && result) {
            this.trackComputedWidget(item, property, result);
        }

        // Boutons par entrée (entryButtons des ObjectProperty) : le
        // clic émet "crm-entry-process" qui remonte jusqu'ici ; on
        // exécute le process avec l'entrée cliquée comme contexte
        if (result) {
            result.addEventListener('crm-entry-process', async (event: Event) => {
                const detail = (event as CustomEvent).detail;
                const context = this.context as any;
                if (detail?.process && context?.executeProcess) {
                    await context.executeProcess(detail.process, detail.entry);
                }
            });
        }

        return result;
    }

    /**
     * Subscribe to the context Classe's property-change notification so that
     * computed widgets can be refreshed when their sources change. Idempotent;
     * chains any previously registered listener. Only applies when the
     * context is a Classe (ObjectProperty sub-renderers use plain data).
     */
    private subscribeToPropertyChanges(): void {
        if (this.subscribedToPropertyChanges) {
            return;
        }
        const context = this.context as any;
        if (!context || typeof context.updatePropertyValue !== 'function') {
            return;
        }
        this.subscribedToPropertyChanges = true;
        const previousListener = context.onPropertyChanged;
        context.onPropertyChanged = async (propertyName: string) => {
            if (previousListener) {
                await previousListener(propertyName);
            }
            await this.refreshComputedWidgets(propertyName);
        };
    }

    /**
     * Register the rendered widget of a computed property with the source
     * properties it depends on:
     * - derivedFrom: the root of the source path (e.g. "animations" for
     *   "animations.date")
     * - formula: identifiers extracted from the formula code, matched against
     *   the known property names (see FormulaProperty.extractDependencies)
     */
    private trackComputedWidget(item: any, property: Property, element: HTMLElement): void {
        const prop = property as any;
        let dependencies: string[] = [];
        if (prop.derivedFrom) {
            const root = String(prop.derivedFrom).split(/[.\[]/, 1)[0];
            if (root) {
                dependencies = [root];
            }
        } else if (property.type === 'formula' && prop.formula) {
            dependencies = FormulaProperty.extractDependencies(prop.formula, Object.keys(this.properties))
                .filter((name: string) => name !== property.name);
        }
        if (dependencies.length === 0) {
            return;
        }
        this.trackedWidgets.push({ item, element, dependencies });
    }

    /**
     * Re-render only the tracked widgets that depend on the changed property,
     * replacing the old element in place. Stale entries (widget no longer in
     * the DOM) are dropped.
     */
    private async refreshComputedWidgets(changedProperty: string): Promise<void> {
        for (let i = this.trackedWidgets.length - 1; i >= 0; i--) {
            const entry = this.trackedWidgets[i];
            if (!entry.element.isConnected) {
                this.trackedWidgets.splice(i, 1);
                continue;
            }
            if (!entry.dependencies.includes(changedProperty)) {
                continue;
            }
            const parent = entry.element.parentNode;
            if (!parent) {
                this.trackedWidgets.splice(i, 1);
                continue;
            }
            // Remove the entry first: renderProperty re-registers the fresh widget
            this.trackedWidgets.splice(i, 1);
            const newElement = await this.renderProperty(entry.item);
            if (newElement) {
                parent.replaceChild(newElement, entry.element);
            } else {
                entry.element.remove();
            }
        }
    }

    /**
     * Render a formula property - displays a complex property path directly (e.g., animations[0].date)
     * Returns the actual property display widget when possible
     */
    private async renderFormulaProperty(item: any): Promise<HTMLElement | null> {
        try {
            // Try to get the property display if it's an ObjectProperty sub-property
            const propertyDisplay = await this.propertyNavigator.getPropertyDisplayForPath(item.name, item.title);
            if (propertyDisplay) {
                return propertyDisplay;
            }
            
            // Fallback: still try to render with simple text
            console.warn(`Could not get property display for ${item.name}, falling back to text`);
            
            const container = document.createElement('div');
            container.className = 'metadata-property';
            
            // Add title if provided
            if (item.title) {
                const titleElement = document.createElement('div');
                titleElement.className = 'metadata-property-key';
                titleElement.textContent = item.title;
                container.appendChild(titleElement);
            }
            
            const valueContainer = document.createElement('div');
            valueContainer.className = 'metadata-property-value';
            
            // Use existing PropertyNavigator instance
            const value = await this.propertyNavigator.getNestedProperty(this.context, item.name);
            
            // Format the value
            if (value === null || value === undefined) {
                valueContainer.textContent = '-';
            } else if (typeof value === 'object') {
                valueContainer.textContent = JSON.stringify(value);
            } else {
                valueContainer.textContent = String(value);
            }
            
            container.appendChild(valueContainer);
            return container;
        } catch (error) {
            console.error(`Error getting formula property ${item.name}:`, error);
            const errorContainer = document.createElement('div');
            errorContainer.className = 'metadata-property';
            errorContainer.textContent = '-';
            return errorContainer;
        }
    }

    private renderButton(item: any): HTMLElement {
        const button = document.createElement("button");
        button.classList.add("mod-cta", "crm-action-button");
        button.textContent = item.label || "Action";
        
        if (item.icon) {
            const icon = document.createElement("span");
            icon.classList.add("button-icon");
            this.vault.app.setIcon(icon, item.icon);
            button.insertBefore(icon, button.firstChild);
        }
        
        if (item.className) {
            button.classList.add(item.className);
        }
        
        button.addEventListener("click", async (e) => {
            e.stopPropagation();
            if (this.context.executeProcess) {
                await this.context.executeProcess(item.process);
            }
        });
        
        return button;
    }

    private async renderContainer(item: any): Promise<HTMLElement> {
        const wrapper = document.createElement("div");
        wrapper.classList.add("metadata-container-wrapper");
        
        if (item.className) {
            wrapper.classList.add(item.className);
        }
        
        if (item.title) {
            const title = document.createElement("h3");
            title.textContent = item.title;
            title.classList.add("container-section-title");
            wrapper.appendChild(title);
        }
        
        const container = document.createElement("div");
        
        if (item.type === 'line') {
            container.classList.add("metadata-line");
        } else if (item.type === 'column') {
            container.classList.add("metadata-column");
        }
        
        if (item.items) {
            await this.renderDisplayItems(container, item.items);
        }
        
        wrapper.appendChild(container);
        return wrapper;
    }

    private async renderTabs(item: any): Promise<HTMLElement> {
        const container = document.createElement("div");
        container.classList.add("metadata-tabs-container");
        
        if (item.className) {
            container.classList.add(item.className);
        }
        
        if (item.title) {
            const title = document.createElement("h3");
            title.textContent = item.title;
            title.classList.add("container-section-title");
            container.appendChild(title);
        }
        
        const tabHeaders = document.createElement("div");
        tabHeaders.classList.add("tab-headers");
        container.appendChild(tabHeaders);
        
        const tabContents = document.createElement("div");
        tabContents.classList.add("tab-contents");
        container.appendChild(tabContents);
        
        if (!item.tabs) return container;

        // Conditions d'affichage par onglet : un onglet dont les
        // conditions échouent (évaluées sur la fiche courante, comme
        // les conditions d'item) n'est ni affiché ni rendu
        const visibleTabs: any[] = [];
        for (const tabConfig of item.tabs) {
            if (tabConfig.conditions && tabConfig.conditions.length > 0) {
                const visible = await this.evaluateConditions(tabConfig.conditions);
                if (!visible) {
                    continue;
                }
            }
            visibleTabs.push(tabConfig);
        }
        if (visibleTabs.length === 0) {
            return container;
        }

        // Keep a reference to each tab content element for lazy rendering
        const tabContentElements: HTMLElement[] = [];
        const renderedTabs = new Set<number>();

        const renderTab = async (index: number) => {
            if (renderedTabs.has(index)) return;
            renderedTabs.add(index);

            const tabConfig = visibleTabs[index];
            const tabContent = tabContentElements[index];
            if (!tabConfig || !tabContent || !tabConfig.items) return;

            await this.renderDisplayItems(tabContent, tabConfig.items);

            // Remove the loading placeholder if any
            tabContent.querySelector('.tab-loading-placeholder')?.remove();
        };

        for (let i = 0; i < visibleTabs.length; i++) {
            const tabConfig = visibleTabs[i];
            
            const tabHeader = document.createElement("button");
            tabHeader.textContent = tabConfig.name;
            tabHeader.classList.add("tab-header");
            if (i === 0) tabHeader.classList.add("active");
            tabHeader.dataset.tabIndex = i.toString();
            tabHeaders.appendChild(tabHeader);
            
            const tabContent = document.createElement("div");
            tabContent.classList.add("tab-content");
            if (i === 0) tabContent.classList.add("active");
            tabContent.dataset.tabIndex = i.toString();
            tabContentElements.push(tabContent);

            if (item.lazy === true && i > 0) {
                // Lazy: the non-active tabs render in the background;
                // show a placeholder until then
                const placeholder = document.createElement("div");
                placeholder.className = "tab-loading-placeholder";
                placeholder.textContent = "Chargement...";
                tabContent.appendChild(placeholder);
            }
            tabContents.appendChild(tabContent);
            
            tabHeader.addEventListener("click", () => {
                tabHeaders.querySelectorAll(".tab-header").forEach(h => h.classList.remove("active"));
                tabContents.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
                tabHeader.classList.add("active");
                tabContent.classList.add("active");
            });
        }

        if (item.lazy === true) {
            // Render ONLY the active tab now: the page appears immediately,
            // the other tabs render in the background (yielding between each
            // so the visible tab is never starved)
            await renderTab(0);
            void (async () => {
                for (let i = 1; i < visibleTabs.length; i++) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                    await renderTab(i);
                }
            })();
        } else {
            for (let i = 0; i < visibleTabs.length; i++) {
                await renderTab(i);
            }
        }
        return container;
    }

    private async renderFold(item: any): Promise<HTMLElement> {
        const container = document.createElement("div");
        container.classList.add("metadata-fold-container");
        
        if (item.className) {
            container.classList.add(item.className);
        }
        
        const foldHeader = document.createElement("div");
        foldHeader.classList.add("fold-header");
        foldHeader.textContent = item.title || "Details";
        container.appendChild(foldHeader);
        
        const foldContent = document.createElement("div");
        foldContent.classList.add("fold-content");
        
        if (item.items) {
            await this.renderDisplayItems(foldContent, item.items);
        }
        
        addFold(foldHeader, foldContent);
        container.appendChild(foldContent);
        
        return container;
    }

    private async renderTable(item: any, currentInstance?: Classe): Promise<HTMLElement> {
        const container = document.createElement("div");
        container.classList.add("metadata-table-container");
        
        if (item.className) {
            container.classList.add(item.className);
        }
        
        if (item.title) {
            const title = document.createElement("h3");
            title.textContent = item.title;
            title.classList.add("container-section-title");
            container.appendChild(title);
        }
        
        if (!item.source) {
            console.warn("Table display item missing source configuration");
            return container;
        }
        
        // Get files based on source filter type
        let files = await this.getFilesForTable(item.source, currentInstance);
        
        const tableConfig = {
            source: item.source,
            columns: item.columns || [],
            totals: item.totals || [],
            title: item.title
        };

        const dynamicTable = new DynamicTable(files, tableConfig, this.vault, currentInstance);
        const tableElement = await dynamicTable.getContainer(this.inline);
        container.appendChild(tableElement);

        return container;
    }

    /**
     * Table de DONNÉES : entrées JSON de la section data d'une classe, pas
     * des fichiers md. Affiche, pour l'instance courante (ex. une Commune),
     * les entrées dont "parent" est son nom (ex. les centres de loisirs de
     * la commune). Rendu volontairement distinct des tables de fichiers :
     * badge « Données », lignes atténuées, et un bouton « Créer la fiche »
     * par ligne qui matérialise l'entrée en fichier md via
     * createInstanceFromDataObject (onCreate s'exécute, la fusion des data
     * de la classe suit). Les entrées ayant déjà une fiche sont omises :
     * une fois créées, elles apparaissent dans les tables de fichiers.
     */
    private async renderDataTable(item: any): Promise<HTMLElement | null> {
        const className = item.source?.class;
        const context = this.context as any;
        if (!className || !context || typeof context.getName !== 'function') {
            console.warn('dataTable display item: missing source.class or context');
            return null;
        }

        const factory = this.vault.getDynamicClassFactory();
        if (!factory) { return null; }

        let allData: any[] = [];
        try {
            allData = await factory.getConfigManager().loadClassData(className);
        } catch (error) {
            console.error(`dataTable: impossible de charger les données de ${className}`, error);
            return null;
        }

        const currentName = context.getName();
        // Enfants de la fiche courante : servent à la dédup des entrées déjà
        // consommées (marqueur dataMerged) et au choix de la fiche cible du
        // bouton Fusionner (les institutions de la commune)
        let children: any[] = [];
        try {
            children = (await context.findChildren?.()) || [];
        } catch { /* pas d'enfants lisibles : on ne filtre pas */ }

        // Entrées déjà consommées par une fiche existante : le merge
        // écrit un marqueur dataMerged (liste des noms d'entrées) sur la
        // fiche cible, on les retire ici pour ne pas re-proposer la ligne
        const mergedEntries = new Set<string>();
        for (const child of children) {
            let marker = await child.getPropertyValue?.('dataMerged');
            if (typeof marker === 'string') {
                try { marker = JSON.parse(marker); } catch { marker = null; }
            }
            if (Array.isArray(marker)) {
                for (const mergedNom of marker) { mergedEntries.add(String(mergedNom)); }
            }
        }

        // Institutions de la fiche (Institution et ses sous-classes :
        // CentreDeLoisirs, Ecole...) : cibles possibles du Fusionner
        let institutionChildren: any[] = [];
        try {
            const configManager = factory.getConfigManager();
            const availableClasses = await configManager.getAvailableClasses();
            const institutionClasses = new Set(
                await configManager.getExtendedClasses(['Institution'], availableClasses)
            );
            for (const child of children) {
                const childClass = child.getClassName?.() ?? child.name;
                if (institutionClasses.has(childClass)) {
                    institutionChildren.push(child);
                }
            }
        } catch { /* classe Institution inconnue : pas de cibles */ }

        // Entrées de la data sans fiche md déjà créée. Par défaut : filtrage
        // par parent (le nom de la fiche courante). source.conditions, si
        // présentes, REMPLACENT ce filtre : les conditions (syntaxe et moteur
        // des conditions de fiches) sont évaluées sur chaque ENTRÉE, et le
        // périmètre parent se ré-exprime avec le mot-clé existant "current"
        // (ex : {property: parent, type: equals, value: current}).
        const entryConditions = item.source?.conditions;
        let entryFilter: ((entry: any) => Promise<boolean>) | null = null;
        if (Array.isArray(entryConditions) && entryConditions.length > 0) {
            const conditionManager = this.vault.conditionManager;
            entryFilter = async (entry: any) => {
                // Pseudo-instance : le moteur de conditions lit l'entrée
                // comme une fiche (chemins imbriqués -> plucking des
                // tableaux, géré par ConditionManager.getPropertyValue)
                const pseudoEntry: any = {
                    getProperty: (propName: string) => ({
                        read: async () => entry[propName]
                    }),
                    getPropertyValue: async (propName: string) => entry[propName]
                };
                try {
                    return await conditionManager.evaluateConditions(entryConditions, pseudoEntry, this.context);
                } catch {
                    return false;
                }
            };
        }
        const rows: any[] = [];
        for (const entry of allData) {
            if (!entry || typeof entry !== 'object') { continue; }
            if (entryFilter) {
                if (!await entryFilter(entry)) { continue; }
            } else if (entry.parent !== currentName) { continue; }
            const entryName = String(entry.nom || entry.name || '');
            if (mergedEntries.has(entryName)) { continue; }
            try {
                const existing = await this.vault.getFromLink(`[[${entryName}]]`);
                if (existing) { continue; }
            } catch { /* pas de fiche : on garde la ligne */ }
            rows.push(entry);
        }
        rows.sort((a, b) => String(a.nom || a.name || '').localeCompare(String(b.nom || b.name || ''), 'fr'));

        if (rows.length === 0) { return null; }

        const container = document.createElement("div");
        container.classList.add("metadata-table-container", "crm-data-table-container");

        if (item.title) {
            const title = document.createElement("h3");
            title.textContent = item.title;
            title.classList.add("container-section-title");
            const badge = document.createElement("span");
            badge.textContent = "Données";
            badge.classList.add("crm-data-badge");
            title.appendChild(badge);
            container.appendChild(title);
        }

        const table = document.createElement("table");
        table.classList.add("crm-data-table");
        const header = document.createElement("thead");
        const headerRow = document.createElement("tr");
        for (const column of item.columns || []) {
            const th = document.createElement("th");
            th.textContent = column.name || column.propertyName;
            headerRow.appendChild(th);
        }
        headerRow.appendChild(document.createElement("th"));
        header.appendChild(headerRow);
        table.appendChild(header);

        const body = document.createElement("tbody");
        for (const entry of rows) {
            const row = document.createElement("tr");
            row.classList.add("crm-data-row");
            for (const column of item.columns || []) {
                let value = entry[column.propertyName];
                // Chemin dans l'entrée (ex. postes[0].poste) : résolu par
                // PropertyNavigator, comme pour les propriétés des fiches
                if (value === undefined
                    && (String(column.propertyName).includes('.') || String(column.propertyName).includes('['))) {
                    try {
                        value = await this.propertyNavigator.getNestedProperty(entry, String(column.propertyName));
                    } catch { value = undefined; }
                }
                const td = document.createElement("td");
                td.textContent = value == null ? '' : String(value);
                row.appendChild(td);
            }
            const actionCell = document.createElement("td");
            actionCell.classList.add("crm-data-actions");
            const createButton = document.createElement("button");
            createButton.classList.add("crm-data-create-btn", "mod-cta");
            createButton.textContent = "Créer la fiche";
            createButton.onclick = async (event: MouseEvent) => {
                event.preventDefault();
                event.stopPropagation();
                createButton.disabled = true;
                createButton.textContent = "...";
                try {
                    const created = await factory.createInstanceFromDataObject(className, entry, this.vault);
                    // Ouvrir la fiche créée (comme le fait le suggesteur) :
                    // l'instance garde une référence fichier à jour même si
                    // onCreate l'a déplacée dans l'arborescence du parent
                    const createdFile = created?.getFile?.();
                    if (createdFile) {
                        this.vault.app.open(createdFile.getPath());
                    }
                    this.vault.app.needDisplayRefresh();
                } catch (error) {
                    console.error(`dataTable: échec de création de ${entry.nom || entry.name}`, error);
                    createButton.disabled = false;
                    createButton.textContent = "Créer la fiche";
                }
            };

            // Fusion : la donnée correspond à une fiche existante qui porte
            // un autre nom. L'utilisateur choisit la fiche ; les propriétés
            // VIDES de celle-ci sont remplies depuis la donnée (les valeurs
            // déjà saisies priment) et un marqueur dataMerged consomme
            // l'entrée (elle disparaît de la table au prochain rendu).
            const mergeButton = document.createElement("button");
            mergeButton.classList.add("crm-data-merge-btn");
            mergeButton.textContent = "Fusionner...";
            mergeButton.title = "Cette donnée correspond à une fiche existante ?";
            mergeButton.onclick = async (event: MouseEvent) => {
                event.preventDefault();
                event.stopPropagation();
                const entryName = String(entry.nom || entry.name || '');
                mergeButton.disabled = true;
                try {
                    if (institutionChildren.length === 0) {
                        this.vault.app.sendNotice?.('Aucune institution dans cette commune à fusionner avec cette donnée.');
                        mergeButton.disabled = false;
                        return;
                    }
                    // Choix STRICTEMENT restreint aux institutions de la
                    // commune (enfants de la fiche courante), avec recherche
                    // floue. selectFile aurait montré toutes les institutions
                    // du vault dès 3 caractères (repli global du suggester).
                    const choices = institutionChildren.map((child: any) => ({
                        name: child.getName?.() ?? String(child),
                        file: child.getFile?.()
                    }));
                    const selected: any = await this.vault.app.selectFromList(choices, {
                        multiple: false,
                        title: `Fusionner « ${entryName} » dans quelle fiche ? (les champs vides seront remplis)`
                    });
                    // Annulé (picker fermé sans choix) : sortie discrète
                    if (!selected || (!selected.name && typeof selected !== 'string')) {
                        mergeButton.disabled = false;
                        return;
                    }
                    const currentFicheName = String(selected.name ?? selected);
                    // Fichier cible : celui renvoyé par le picker, sinon
                    // résolu par nom (repli si la couche de sélection ne
                    // renvoie que le libellé)
                    let targetFile: any = selected.file;
                    if (!targetFile && currentFicheName) {
                        const resolved: any = await this.vault.getFromLink(`[[${currentFicheName}]]`);
                        targetFile = resolved?.getFile?.() ?? resolved;
                        if (targetFile) {
                            console.warn(`[Fusionner] fiche cible « ${currentFicheName} » résolue par nom : le picker n'a pas renvoyé de fichier`);
                        }
                    }
                    if (!targetFile) {
                        this.vault.app.sendNotice?.(`Impossible de trouver le fichier de la fiche « ${currentFicheName} » : fusion annulée.`);
                        mergeButton.disabled = false;
                        return;
                    }

                    // Métadonnées lues AVANT le renommage : après un move,
                    // le metadataCache d'Obsidian n'a pas encore indexé le
                    // nouveau chemin — une lecture après renverrait {} et
                    // laisserait les valeurs de la donnée écraser des
                    // champs déjà saisis
                    const metadata = await this.vault.app.getMetadata(targetFile) || {};

                    // Renommage proposé : prérempli avec le nom ACTUEL de
                    // la fiche (l'existant prime sur la donnée) — OK tel
                    // quel = garder le nom actuel, la saisie reste libre.
                    // Annulé (null) ou texte vide → la fiche garde son nom.
                    // La fiche reste la même : seul son nom change.
                    let finalFicheName = currentFicheName;
                    if (entryName && entryName !== currentFicheName
                        && typeof this.vault.app.promptText === 'function') {
                        const proposed = await this.vault.app.promptText({
                            title: `Renommer « ${currentFicheName} » en ? (vide = garder le nom actuel)`,
                            value: currentFicheName
                        });
                        if (proposed && proposed.trim() && proposed.trim() !== currentFicheName) {
                            const newName = proposed.trim();
                            finalFicheName = newName;
                            const folderPath = typeof targetFile.getFolderPath === 'function'
                                ? targetFile.getFolderPath()
                                : String(targetFile.path || '').substring(0, String(targetFile.path || '').lastIndexOf('/'));
                            if (typeof targetFile.move === 'function') {
                                await targetFile.move(folderPath, `${newName}.md`);
                            } else {
                                await this.vault.app.move(targetFile, folderPath ? `${folderPath}/${newName}.md` : `${newName}.md`);
                            }
                        }
                    }

                    // Fusion : les propriétés VIDES de la fiche sont remplies
                    // depuis la donnée (les valeurs déjà saisies priment)
                    let merged: { [key: string]: any } = { ...metadata };
                    const populateManager = (this.vault as any).getPopulateManager?.();
                    if (populateManager?.mergeDataWithMetadata) {
                        merged = await populateManager.mergeDataWithMetadata(className, entry, metadata);
                    }
                    // type n'est pas rempli par mergeDataWithMetadata (réservé
                    // aux process de changement de classe) : on le remplit
                    // s'il est vide — un centre fusionné devient « Centre de
                    // loisirs », une école « Ecole »
                    if (!merged.type && entry.type) {
                        merged.type = entry.type;
                    }
                    let marker = merged['dataMerged'];
                    if (typeof marker === 'string') {
                        try { marker = JSON.parse(marker); } catch { marker = null; }
                    }
                    if (!Array.isArray(marker)) { marker = []; }
                    if (!marker.includes(entryName)) {
                        merged['dataMerged'] = [...marker, entryName];
                    }
                    await this.vault.app.updateMetadata(targetFile, merged);

                    // Le renommage suivi du déplacement folder-note (~500 ms)
                    // peut laisser le metadataCache d'Obsidian indexé sur un
                    // état périmé : une réécriture différée de la fiche (même
                    // métadonnées, processFrontMatter fusionne) force la
                    // réindexation du chemin final. Silencieuse : best effort.
                    const ficheNameForHeal = finalFicheName;
                    setTimeout(() => {
                        void (async () => {
                            try {
                                const resolved: any = await this.vault.getFromLink(`[[${ficheNameForHeal}]]`);
                                const healedFile: any = resolved?.getFile?.() ?? resolved;
                                if (healedFile) {
                                    const fresh = await this.vault.app.getMetadata(healedFile) || {};
                                    await this.vault.app.updateMetadata(healedFile, fresh);
                                }
                            } catch { /* cache déjà à jour : rien à faire */ }
                        })();
                    }, 1200);

                    // Feedback visible : combien de champs ont été remplis
                    const filledCount = Object.keys(merged).filter((key) =>
                        key !== 'dataMerged'
                        && (metadata[key] === undefined || metadata[key] === null || metadata[key] === '')
                        && merged[key] !== undefined && merged[key] !== null && merged[key] !== ''
                    ).length;
                    this.vault.app.sendNotice?.(`Fusion OK dans « ${currentFicheName} » : ${filledCount} champ(s) rempli(s).`);

                    // Ouvrir la fiche fusionnée (comme le bouton Créer la
                    // fiche) : résolution fraîche par nom — le renommage a
                    // pu changer le chemin de la cible depuis le picker
                    try {
                        const openTarget: any = await this.vault.getFromLink(`[[${finalFicheName}]]`);
                        const openPath = openTarget?.getFile?.()?.getPath?.()
                            ?? targetFile.getPath?.()
                            ?? targetFile.path;
                        if (openPath) {
                            this.vault.app.open(openPath);
                        }
                    } catch { /* ouverture best effort */ }

                    this.vault.app.needDisplayRefresh();
                } catch (error) {
                    console.error(`dataTable: échec de fusion de ${entry.nom || entry.name}`, error);
                    this.vault.app.sendNotice?.(`Échec de la fusion : ${(error as Error).message}`);
                    mergeButton.disabled = false;
                }
            };

            actionCell.appendChild(createButton);
            actionCell.appendChild(mergeButton);
            row.appendChild(actionCell);
            body.appendChild(row);
        }

        table.appendChild(body);
        container.appendChild(table);
        return container;
    }

    /**
     * Timeline : journal d'une ObjectProperty fusionné chronologiquement avec
     * des instances dérivées (ex: suivie d'une institution + ses actions
     * réalisées). Les entrées manuelles restent éditables, les lignes
     * dérivées sont en lecture seule (données dérivées, jamais copiées).
     */
    private async renderTimeline(item: TimelineItem): Promise<HTMLElement | null> {
        const container = document.createElement("div");
        container.classList.add("metadata-table-container");

        if (item.title) {
            const title = document.createElement("h3");
            title.textContent = item.title;
            title.classList.add("container-section-title");
            container.appendChild(title);
        }

        const property = this.properties[item.property];
        if (!property) {
            console.warn(`Timeline display item: property not found: ${item.property}`);
            return container;
        }
        if (!this.context?.getPropertyValue) {
            console.warn(`Timeline display item "${item.property}": context is not a Classe instance`);
            return container;
        }

        let values = await this.context.getPropertyValue(item.property);
        if (typeof values === 'string') {
            try {
                values = JSON.parse(values);
            } catch {
                values = [];
            }
        }
        if (!Array.isArray(values)) {
            values = [];
        }

        const update = this.updateCallback
            ? async (newValue: any) => await this.updateCallback!(item.property, newValue)
            : async (newValue: any) => {
                // Contexte Classe (display de fiche, cf. ClassConfigManager :
                // pas d'updateCallback) : updateValue n'existe pas, c'est
                // updatePropertyValue qui persiste dans les métadonnées
                if (this.context.updatePropertyValue) {
                    await this.context.updatePropertyValue(item.property, newValue);
                } else if (this.context.updateValue) {
                    await this.context.updateValue(item.property, newValue);
                }
            };

        const timeline = new TimelineDisplay(
            property,
            this.vault,
            this.context,
            (source: any, currentInstance?: Classe) => this.getFilesForTable(source, currentInstance)
        );
        container.appendChild(await timeline.render(item, values, update));
        return container;
    }

    /**
     * Circle : graphique circulaire (donut) des chiffres clés, segments
     * groupés par la valeur d'une propriété (ex: etat), total au centre.
     * Même résolution de source et même calcul que les number items.
     */
    /**
     * Agenda (mois / semaine / liste) des événements d'une classe :
     * fiches datées ou entrées d'une ObjectProperty (ex : animations).
     * Les fiches sont résolues une fois (getFilesForTable, mêmes filters
     * que les tables) ; la navigation et le sélecteur de vue re-rendent
     * localement.
     */
    private async renderAgenda(item: any): Promise<HTMLElement | null> {
        const container = document.createElement('div');
        container.classList.add('metadata-table-container');
        if (item.className) {
            container.classList.add(item.className);
        }

        if (!item.source) {
            console.warn('Agenda display item missing source configuration');
            return container;
        }

        const agenda = new AgendaDisplay(
            this.vault.app,
            (source: any, currentInstance?: Classe) => this.getFilesForTable(source, currentInstance)
        );
        container.appendChild(await agenda.render(item, this.context));
        return container;
    }

    private async renderKanban(item: any): Promise<HTMLElement | null> {
        const container = document.createElement('div');
        container.classList.add('metadata-table-container');
        if (item.className) {
            container.classList.add(item.className);
        }

        if (!item.source) {
            console.warn('Kanban display item missing source configuration');
            return container;
        }

        const kanban = new KanbanDisplay(
            this.vault.app,
            (source: any, currentInstance?: Classe) => this.getFilesForTable(source, currentInstance)
        );
        container.appendChild(await kanban.render(item, this.context));
        return container;
    }

    private async renderCircle(item: any): Promise<HTMLElement | null> {
        const container = document.createElement('div');
        container.classList.add('metadata-table-container');
        if (item.className) {
            container.classList.add(item.className);
        }

        const files = await this.getFilesForTable(item.source, this.context);
        const formula = item.value?.formula ?? 'count';
        const propertyName = item.value?.propertyName;

        // Regroupement des fichiers par valeur de la propriété groupBy.
        // Les fichiers sans valeur partagent un segment isolé (pas fusionnés).
        const groups = new Map<string, any[]>();
        const groupOrders: string[] = [];
        for (const file of files) {
            let key: any;
            try {
                key = await file.getPropertyValue?.(item.groupBy);
            } catch {
                key = undefined;
            }
            const label = (key === null || key === undefined || key === '') ? '—' : String(key);
            if (!groups.has(label)) {
                groups.set(label, []);
                groupOrders.push(label);
            }
            groups.get(label)!.push(file);
        }

        // Valeur par groupe via la mécanique des number items
        const segments: CircleSegment[] = [];
        for (const label of groupOrders) {
            const groupFiles = groups.get(label)!;
            let value = 0;
            try {
                value = await NumberDisplay.calculateValue(
                    groupFiles, formula, propertyName, undefined, this.context, this.vault
                );
            } catch {
                value = 0;
            }
            if (value <= 0) { continue; }

            // Couleur : explicite depuis la config, sinon les options du
            // SelectProperty groupé, sinon la palette par défaut
            let color: string | undefined = item.colors?.[label];
            if (!color) {
                try {
                    const property = groupFiles[0]?.getProperty?.(item.groupBy);
                    color = property?.options?.find?.((option: any) => option.name === label)?.color;
                } catch {
                    color = undefined;
                }
            }
            segments.push({ label, value, color: color || undefined });
        }

        const circle = new CircleDisplay({
            title: item.title,
            centerLabel: item.centerLabel,
            segments,
            size: item.size,
            legend: item.legend,
            unit: item.value?.unit,
            thousandsSeparator: item.thousandsSeparator
        });
        container.appendChild(circle.container);
        return container;
    }

    /**
     * Get files for a table based on source configuration
     */
    // Cache des sources résolues : les items d'une même page partageant la
    // même source (classe + conditions + fichier courant) ne rescanment pas
    // le vault chacun leur tour. Clé valide pour la durée du rendu courant.
    private sourceCache = new Map<string, Promise<Classe[]>>();

    private async getFilesForTable(source: any, currentInstance?: Classe): Promise<Classe[]> {
        const cacheKey = JSON.stringify({
            class: source?.class,
            smartFilter: source?.smartFilter,
            // groups et operator participent au filtrage APRES le cache :
            // ils DOIVENT être dans la clé, sinon des sources ne différant
            // que par leurs groups partagent le résultat du premier calcul
            // (ex: les trois chiffres d'affaires d'une page affichent la
            // même valeur, celle du premier)
            conditions: source?.conditions,
            groups: source?.groups,
            operator: source?.operator,
            current: currentInstance?.getPath?.() ?? null
        });

        const cached = this.sourceCache.get(cacheKey);
        if (cached) {
            // Copy the array: callers sort/filter their result in place and
            // must not reorder the shared one
            const files = [...await cached];
            return files;
        }

        const promise = this.getFilesForTableInner(source, currentInstance)
            .catch(error => {
                // Don't cache failures: a retry should rescan
                this.sourceCache.delete(cacheKey);
                throw error;
            });
        this.sourceCache.set(cacheKey, promise);

        const files = await promise;
        return [...files];
    }

    private async getFilesForTableInner(source: any, currentInstance?: Classe): Promise<Classe[]> {
        let instances: Classe[] = [];
        
        // Check if source.class contains a dot (ClassName.propertyName notation)
        if (source.class.includes('.')) {
            return await this.getObjectPropertyItems(source, currentInstance);
        }
        
        // Get instances based on filter type (original logic for regular classes)
        const factory = this.vault.getDynamicClassFactory();
        if (!factory) {
            console.warn("DynamicClassFactory not available");
            return [];
        }

        const smartFilter = source.smartFilter || 'all';
        
        switch (smartFilter) {
            case 'all':
                instances = await factory.getAllInstancesForClass(source.class, this.vault);
                break;
            
            case 'children':
                if (currentInstance) {
                    instances = await (currentInstance as any).findChildren?.() || [];
                }
                break;
            
            case 'parent':
                if (currentInstance) {
                    const parentFile = await (currentInstance as any).getParentFile?.();
                    if (parentFile) {
                        const parent = await this.vault.getFromFile(parentFile);
                        if (parent) {
                            instances = [parent];
                        }
                    }
                }
                break;
            
            case 'siblings':
                if (currentInstance) {
                    const parentFile = await (currentInstance as any).getParentFile?.();
                    if (parentFile) {
                        const parent = await this.vault.getFromFile(parentFile);
                        if (parent) {
                            const siblings = await (parent as any).findChildren?.() || [];
                            // Exclude current instance
                            const currentPath = currentInstance.getPath();
                            instances = siblings.filter((s: Classe) => s.getPath() !== currentPath);
                        }
                    }
                }
                break;
            
            case 'roots':
                // Get all instances and filter those without parent
                const allInstances = await factory.getAllInstancesForClass(source.class, this.vault);
                instances = [];
                for (const instance of allInstances) {
                    const parentFile = await (instance as any).getParentFile?.();
                    if (!parentFile) {
                        instances.push(instance);
                    }
                }
                break;
            
            default:
                console.warn(`Unknown smartFilter type: ${smartFilter}`);
        }

        // Filter by class name for smartFilter cases that don't inherently filter by class.
        // source.class ET ses sous-classes : une fiche Ecole/CentreDeLoisirs
        // (extend: Institution) doit apparaître dans la table Institution
        if (smartFilter !== 'all' && smartFilter !== 'roots' && !source.class.includes('.')) {
            const instanceClassNames = [...new Set(instances.map((i: any) => i.name))] as string[];
            const accepted = await this.getExtendedClassNames(source.class, instanceClassNames);
            instances = instances.filter((instance: any) => accepted.has(instance.name));
        }

        // Apply conditions if specified
        if (source.conditions && source.conditions.length > 0) {
            const validationFn = this.vault.conditionManager.createValidationFunction(source.conditions, currentInstance);

            const filtered: Classe[] = [];
            for (let i = 0; i < instances.length; i++) {
                // Céder le thread régulièrement : une condition lourde
                // (relatedClass) évaluée sur des centaines d'instances
                // gelait l'interface pendant toute la passe
                if (i > 0 && i % 20 === 0) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                }
                const isValid = await validationFn(instances[i]);
                if (isValid) {
                    filtered.push(instances[i]);
                }
            }
            instances = filtered;
        }

        // Apply hierarchical groups if specified
        // Normalize: YAML shorthand allows groups as a single object
        // (groups:\n  conditions:) instead of a list; without this the
        // filter is silently ignored (groups.length is undefined).
        const rawGroups = Array.isArray(source.groups)
            ? source.groups
            : (source.groups && typeof source.groups === 'object' ? [source.groups] : undefined);

        if (rawGroups && rawGroups.length > 0) {

            // Create a ConditionConfig with the groups
            const conditionConfig = {
                operator: source.operator || 'AND',
                groups: rawGroups,
                conditions: source.conditions || []
            };
            
            const validationFn = this.vault.conditionManager.createHierarchicalValidationFunction(conditionConfig, currentInstance);
            
            const filtered: Classe[] = [];
            for (let i = 0; i < instances.length; i++) {
                // Céder le thread régulièrement (cf. boucle conditions)
                if (i > 0 && i % 20 === 0) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                }
                const isValid = await validationFn(instances[i]);
                if (isValid) {
                    filtered.push(instances[i]);
                }
            }
            instances = filtered;
        }

        return instances;
    }

    /**
     * source.class et ses sous-classes (ex : Institution -> Ecole,
     * CentreDeLoisirs via extend). Repli sur le nom seul si la factory
     * ou la config ne sont pas disponibles.
     */
    private async getExtendedClassNames(className: string, availableClasses: string[]): Promise<Set<string>> {
        const factory = this.vault.getDynamicClassFactory();
        if (!factory) {
            return new Set([className]);
        }
        try {
            const configManager = factory.getConfigManager();
            const extended = await configManager.getExtendedClasses([className], availableClasses);
            return new Set(extended);
        } catch (error) {
            console.warn(`Failed to resolve subclasses of ${className}:`, error);
            return new Set([className]);
        }
    }

    /**
     * Get ObjectProperty items from ClassName.propertyName notation
     */
    private async getObjectPropertyItems(source: any, currentInstance?: Classe): Promise<Classe[]> {
        const [className, propertyName] = source.class.split('.');
        
        const factory = this.vault.getDynamicClassFactory();
        if (!factory) {
            console.warn("DynamicClassFactory not available");
            return [];
        }

        // Get all instances of the specified class
        let instances: Classe[] = [];
        const smartFilter = source.smartFilter || 'all';
        
        switch (smartFilter) {
            case 'all':
                instances = await factory.getAllInstancesForClass(className, this.vault);
                break;
            
            case 'children':
                if (currentInstance) {
                    instances = await (currentInstance as any).findChildren?.() || [];
                }
                break;
                
            case 'parent':
                if (currentInstance) {
                    const parentFile = await (currentInstance as any).getParentFile?.();
                    if (parentFile) {
                        const parent = await this.vault.getFromFile(parentFile);
                        if (parent && parent.name === className) {
                            instances = [parent];
                        }
                    }
                }
                break;
                
            default:
                instances = await factory.getAllInstancesForClass(className, this.vault);
        }

        // Extract ObjectProperty items from each instance
        const objectPropertyItems: Classe[] = [];
        
        for (const instance of instances) {
            try {
                const property = instance.getProperty(propertyName);
                if (property && property.type === 'object') {
                    const propertyValue = await property.read(instance);
                    
                    if (Array.isArray(propertyValue)) {
                        // Create pseudo-instances for each object in the array
                        propertyValue.forEach((obj: any, index: number) => {
                            if (obj && typeof obj === 'object') {
                                const pseudoInstance = this.createPseudoInstance(
                                    obj, 
                                    instance, 
                                    propertyName, 
                                    index,
                                    className
                                );
                                objectPropertyItems.push(pseudoInstance);
                            }
                        });
                    }
                }
            } catch (error) {
                console.warn(`Error reading property ${propertyName} from ${instance.getName()}:`, error);
            }
        }

        // Apply conditions if specified
        if (source.conditions && source.conditions.length > 0) {
            const validationFn = this.vault.conditionManager.createValidationFunction(source.conditions, currentInstance);
            
            const filtered: Classe[] = [];
            for (const item of objectPropertyItems) {
                if (await validationFn(item)) {
                    filtered.push(item);
                }
            }
            return filtered;
        }

        return objectPropertyItems;
    }

    /**
     * Create a pseudo-instance that behaves like a Classe for ObjectProperty objects
     */
    private createPseudoInstance(obj: any, parentInstance: Classe, propertyName: string, index: number, parentClassName: string): Classe {
        // Capture reference to DisplayRenderer instance
        const displayRenderer = this;
        
        // Create a pseudo-instance that implements the necessary Classe interface
        const pseudoInstance: any = {
            _isObjectPropertyItem: true,
            _parentInstance: parentInstance,
            _propertyName: propertyName,
            _index: index,
            _objectData: obj,
            _className: `${parentClassName}.${propertyName}`,
            
            getName: () => parentInstance.getName(), // Nom du fichier parent
            getPath: () => `${parentInstance.getPath()}#${propertyName}[${index}]`,
            getClassName: () => parentClassName, // Nom de la classe parent (Entreprise, Formation, etc.)
            
            // Add missing methods for full Classe compatibility
            getPropertyValue: async (propName: string) => {
                // Handle special properties
                if (propName === '_fileName' || propName === '_filename') {
                    return `${parentInstance.getName()}.${propertyName}[${index}]`;
                }
                if (propName === '_parentFile') {
                    return parentInstance.getName();
                }
                
                // Handle complex property expressions (like "animateurs.filter(animateur=$current).tarif")
                if (propName.includes('.') || propName.includes('filter') || propName.includes('$current')) {
                    try {
                        return displayRenderer.propertyNavigator.evaluateComplexProperty(propName, obj, parentInstance);
                    } catch (error) {
                        console.warn(`Error processing complex property ${propName}:`, error);
                        return undefined;
                    }
                }
                
                // Simple property access
                return obj[propName];
            },
            
            // Simulate property access for the object data
            getProperty: (propName: string) => {
                // Handle special properties
                if (propName === '_fileName' || propName === '_filename') {
                    return {
                        read: async () => `${parentInstance.getName()}.${propertyName}[${index}]`,
                        type: 'text',
                        name: '_fileName',
                        getDisplay: async (instance: any) => {
                            const div = document.createElement('div');
                            div.classList.add('property-display', 'filename-property');
                            div.textContent = `${parentInstance.getName()}.${propertyName}[${index}]`;
                            return div;
                        }
                    };
                }
                if (propName === '_parentFile') {
                    return {
                        read: async () => parentInstance.getName(),
                        type: 'text',
                        name: '_parentFile',
                        getDisplay: async (instance: any) => {
                            const div = document.createElement('div');
                            div.classList.add('property-display', 'parent-file-property');
                            div.textContent = parentInstance.getName();
                            return div;
                        }
                    };
                }
                
                // Get the real ObjectProperty and its configured properties
                const objectProperty = parentInstance.getProperty(propertyName);
                if (objectProperty && (objectProperty as any).properties) {
                    const realProperty = (objectProperty as any).properties[propName];
                    if (realProperty) {
                        // Clone the real property and adapt it for our object data
                        return {
                            ...realProperty,
                            read: async () => obj[propName],
                            getDisplay: async (instance: any) => {
                                // Use the real property's fillDisplay method with our data
                                const value = obj[propName];
                                const updateFn = async (newValue: any) => {
                                    obj[propName] = newValue;
                                    // Could trigger parent update here if needed
                                };
                                return realProperty.fillDisplay(value, updateFn);
                            }
                        };
                    }
                }
                
                // Fallback to mock property if no real property found
                return {
                    read: async () => obj[propName],
                    type: 'text', // Default type
                    name: propName,
                    getDisplay: async (instance: any) => {
                        // Create a simple display for the property value
                        const div = document.createElement('div');
                        div.classList.add('property-display');
                        
                        const value = obj[propName];
                        if (value !== undefined && value !== null) {
                            div.textContent = String(value);
                        } else {
                            div.textContent = '-';
                            div.classList.add('empty-value');
                        }
                        
                        return div;
                    }
                };
            },
            
            // For special properties like _fileName
            getFileName: () => parentInstance.getName(), // Nom du fichier parent
            
            // Add getDisplay method for rendering
            getDisplay: async () => {
                const container = document.createElement('div');
                container.classList.add('object-property-item-display');
                
                // Add item header
                const header = document.createElement('div');
                header.classList.add('object-property-header');
                header.textContent = `${parentInstance.getName()}.${propertyName}[${index}]`;
                container.appendChild(header);
                
                // Add object properties
                const content = document.createElement('div');
                content.classList.add('object-property-content');
                
                Object.keys(obj).forEach(key => {
                    const row = document.createElement('div');
                    row.classList.add('property-row');
                    
                    const label = document.createElement('label');
                    label.textContent = key;
                    label.classList.add('property-label');
                    
                    const value = document.createElement('span');
                    value.textContent = String(obj[key] || '');
                    value.classList.add('property-value');
                    
                    row.appendChild(label);
                    row.appendChild(value);
                    content.appendChild(row);
                });
                
                container.appendChild(content);
                return container;
            },
            
            // Add other common Classe methods
            getFile: () => {
                // Return the parent file (since getName() returns parent name)
                const parentFile = parentInstance.getFile?.();
                if (parentFile) {
                    return parentFile;
                }
                // Fallback to mock file with parent name
                return {
                    getName: (withExtension?: boolean) => {
                        const name = parentInstance.getName();
                        return withExtension ? `${name}.md` : name;
                    },
                    getPath: () => parentInstance.getPath(),
                    name: `${parentInstance.getName()}.md`,
                    basename: parentInstance.getName()
                };
            },
            getVault: () => parentInstance.getVault?.() || displayRenderer.vault,
            updatePropertyValue: async (propName: string, value: any) => {
                // Update the local object for immediate UI feedback
                obj[propName] = value;
                
                // Get the current array value from the parent file
                const currentArrayValue = await parentInstance.getPropertyValue(propertyName);
                
                if (Array.isArray(currentArrayValue) && index >= 0 && index < currentArrayValue.length) {
                    // Update the specific item in the array
                    currentArrayValue[index][propName] = value;
                    
                    // Save the entire updated array back to the parent file
                    await parentInstance.updatePropertyValue(propertyName, currentArrayValue);
                } else {
                    console.error(`❌ Index ${index} invalide pour le tableau ${propertyName} de longueur ${currentArrayValue?.length}`);
                }
            },
            
            // Provide direct access to object properties
            ...obj
        };
        
        return pseudoInstance as Classe;
    }

    /**
     * Render a number display item
     */
    private async renderNumber(item: NumberDisplayItem): Promise<HTMLElement | null> {
        try {
            // Use NumberDisplay.fromConfig to handle all calculation logic
            const numberDisplay = await NumberDisplay.fromConfig(
                item,
                this.vault,
                this.context,
                this.getFilesForTable.bind(this)
            );
            
            const container = document.createElement('div');
            if (item.className) {
                container.className = item.className;
            }
            
            if (item.title) {
                const title = document.createElement('h3');
                title.textContent = item.title;
                title.classList.add('container-section-title');
                container.appendChild(title);
            }
            
            container.appendChild(numberDisplay.container);
            
            return container;
        } catch (error) {
            console.error('Error rendering number display:', error);
            
            // Return error placeholder
            const errorDiv = document.createElement('div');
            errorDiv.className = 'crm-number-display-error crm-display-error';
            errorDiv.textContent = 'Error loading number display';
            return errorDiv;
        }
    }

    /**
     * Render a map display item
     */
    private async renderMap(item: MapDisplayItem): Promise<HTMLElement | null> {
        try {
            const container = document.createElement('div');
            container.classList.add('crm-map-display');
            
            if (item.className) {
                container.classList.add(item.className);
            }
            
            if (item.title) {
                const title = document.createElement('h3');
                title.textContent = item.title;
                title.classList.add('container-section-title');
                container.appendChild(title);
            }
            
            if (!item.source) {
                console.warn("Map display item missing source configuration");
                return container;
            }
            
            // Create loading placeholder
            const placeholder = document.createElement('div');
            placeholder.className = 'map-loading-placeholder';
            placeholder.style.height = item.height || '500px';
            placeholder.textContent = '🗺️ Chargement de la carte...';
            container.appendChild(placeholder);
            
            // Load map asynchronously
            setTimeout(async () => {
                try {
                    const work = async () => {
                        // Get files based on source filter type
                        const files = await this.getFilesForTable(item.source, this.context);

                        // Replace placeholder
                        placeholder.remove();

                        // Create map using DynamicMap.fromConfig
                        await DynamicMap.fromConfig(item, this.vault, container, files, this.context);
                    };

                    // Le rendu différé s'échappe du scope du rendu principal :
                    // sans scope propre, la résolution des marqueurs re-scannerait
                    // le vault pour chaque lien et gèlerait l'interface
                    if (typeof (this.vault as any).withReadScope === 'function') {
                        await (this.vault as any).withReadScope(work);
                    } else {
                        await work();
                    }
                } catch (error) {
                    console.error('Error loading map:', error);
                    placeholder.textContent = '❌ Erreur lors du chargement de la carte';
                    placeholder.classList.add('crm-map-error');
                }
            }, 100);
            
            return container;
            
        } catch (error) {
            console.error('Error rendering map display:', error);
            
            const errorDiv = document.createElement('div');
            errorDiv.className = 'crm-map-display-error crm-display-error';
            errorDiv.textContent = 'Error loading map display';
            return errorDiv;
        }
    }

}
