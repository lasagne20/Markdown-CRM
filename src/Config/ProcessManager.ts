import { Classe } from '../vault/Classe';
import { Vault } from '../vault/Vault';
import { ConditionManager, Condition } from './ConditionManager';
import { ClassConfig } from './interfaces';
import { Data } from '../vault/Data';
import { IFile } from '../interfaces/IApp';
import { TemplateEngine } from './TemplateEngine';
import { WriteBackRule, WriteBackScalarRule } from '../integrations/interfaces/flows';

/**
 * Process trigger types
 */
export type ProcessTrigger = 'onCreate' | 'onUpdate' | 'onDelete' | 'onPropertyChange';

/**
 * Base action interface
 */
interface BaseAction {
    type: string;
}

/**
 * Update class action - changes the class of an instance
 */
export interface UpdateClassAction extends BaseAction {
    type: 'UpdateClassAction';
    newClass: string;
}

/**
 * Update property action - sets the value of a property on the instance.
 * Example: pre-fill an Institution's "type" from keywords in its file name.
 */
export interface UpdatePropertyAction extends BaseAction {
    type: 'UpdatePropertyAction';
    property: string;
    value: any;
}

/**
 * Create file action - creates a new file
 */
export interface CreateFileAction extends BaseAction {
    type: 'CreateFileAction';
    className: string;
    name?: string;
    properties?: { [key: string]: any };
}

/**
 * Name normalization options for RenameFileAction
 * separators: characters replaced by a single space (default: [".", "_", "-"])
 * capitalizeEach: capitalize each part ("jean" -> "Jean"), accents handled (default: true)
 */
export interface NormalizeNameOptions {
    separators?: string[];
    capitalizeEach?: boolean;
}

/**
 * Rename file action - renames the file based on a template
 * normalize: transforms the generated name into "Prénom Nom" form
 * ("jean-pierre_dupont" -> "Jean Pierre Dupont")
 */
export interface RenameFileAction extends BaseAction {
    type: 'RenameFileAction';
    template: string; // Template like "{current} - {property}"
    normalize?: boolean | NormalizeNameOptions;
}

/**
 * Integration action - delegates to a configured integration tool
 * (invoicing, llm, custom) via the injected IntegrationManager
 * (vault.integrationManager). Example: GenerateQuote, SummarizeAction.
 */
export interface IntegrationAction extends BaseAction {
    type: 'IntegrationAction';
    tool: string;
    flow: string;
    with?: Record<string, any>;
    assign?: string; // property receiving the flow result
    /**
     * Écritures différées à la validation d'un devis : montants calculés
     * par l'outil vers des entrées de la fiche (ex: financeurs[].montant).
     */
    writeBack?: Array<WriteBackRule | WriteBackScalarRule>;
}

/**
 * Union type for all actions
 */
export type ProcessAction = UpdateClassAction | UpdatePropertyAction | CreateFileAction | RenameFileAction | IntegrationAction;

/**
 * Process configuration
 */
export interface ProcessConfig {
    name: string;
    description?: string;
    triggers?: ProcessTrigger[];
    conditions: Condition[];
    actions: ProcessAction[];
}

/**
 * ProcessManager handles execution of configured processes
 */
export class ProcessManager {
    private conditionManager: ConditionManager;
    private vault: Vault;
    private configCache: Map<string, ClassConfig> = new Map();

    constructor(vault: Vault) {
        this.vault = vault;
        this.conditionManager = new ConditionManager(vault);
    }

    /**
     * Load and cache class configuration
     * @param className Name of the class
     * @returns Class configuration or null if not found
     */
    private async getClassConfig(className: string): Promise<ClassConfig | null> {
        // Check cache first
        if (this.configCache.has(className)) {
            return this.configCache.get(className)!;
        }

        // Load from factory
        const factory = this.vault.getDynamicClassFactory();
        if (!factory) {
            return null;
        }

        const config = await factory.getClassConfig(className);
        if (config) {
            this.configCache.set(className, config);
        }

        return config;
    }

    /**
     * Clear cached configuration for a class (useful when config changes)
     * @param className Name of the class to clear, or undefined to clear all
     */
    public clearCache(className?: string): void {
        if (className) {
            this.configCache.delete(className);
        } else {
            this.configCache.clear();
        }
    }

    /**
     * Run all processes for a class instance
     * @param className Name of the class
     * @param instance Instance to run processes on
     * @param trigger Trigger type (onCreate, onUpdate, onPropertyChange, etc.)
     * @param changedProperty Optional property name that changed (for onPropertyChange)
     */
    async runProcesses(
        className: string,
        instance: Classe,
        trigger: ProcessTrigger = 'onUpdate',
        changedProperty?: string
    ): Promise<void> {
        // Load class configuration
        const classConfig = await this.getClassConfig(className);
        if (!classConfig || !classConfig.process || classConfig.process.length === 0) {
            return; // No processes configured
        }


        // Execute each process in order
        for (const processConfig of classConfig.process) {
            try {
                await this.runProcess(processConfig, instance, trigger, changedProperty);
            } catch (error) {
                console.error(`❌ Error executing process ${processConfig.name}:`, error);
                // Continue with next process even if one fails
            }
        }
    }

    /**
     * Execute a process manually (e.g., from a button)
     *
     * @param entryContext Entrée d'une ObjectProperty cliquée
     * (entryButtons) : expose les champs de l'entrée aux placeholders
     * {entry.x} des actions.
     */
    async execute(processConfig: ProcessConfig, instance: Classe, entryContext?: any): Promise<void> {

        // Evaluate conditions (pass instance as currentDocument for context)
        const conditionsMet = await this.conditionManager.evaluateConditions(
            processConfig.conditions,
            instance,
            instance
        );

        if (!conditionsMet) {
            return;
        }


        // Execute all actions in order
        for (const action of processConfig.actions) {
            await this.executeAction(action, instance, undefined, entryContext);
        }
    }

    /**
     * Run a single process
     */
    private async runProcess(
        processConfig: ProcessConfig,
        instance: Classe,
        trigger: ProcessTrigger,
        changedProperty?: string
    ): Promise<void> {
        // Check if this process should run for this trigger
        const triggers = processConfig.triggers || ['onUpdate'];
        if (!triggers.includes(trigger)) {
            return;
        }

        // Evaluate conditions (pass instance as currentDocument for context)
        const conditionsMet = await this.conditionManager.evaluateConditions(
            processConfig.conditions,
            instance,
            instance
        );

        if (!conditionsMet) {
            return;
        }


        // Execute all actions in order
        for (const action of processConfig.actions) {
            await this.executeAction(action, instance, changedProperty);
        }
    }

    /**
     * Execute a single action
     */
    private async executeAction(
        action: ProcessAction,
        instance: Classe,
        changedProperty?: string,
        entryContext?: any
    ): Promise<void> {

        switch (action.type) {
            case 'UpdateClassAction':
                await this.executeUpdateClassAction(action, instance);
                break;

            case 'UpdatePropertyAction':
                await this.executeUpdatePropertyAction(action, instance);
                break;

            case 'CreateFileAction':
                await this.executeCreateFileAction(action, instance);
                break;

            case 'RenameFileAction':
                await this.executeRenameFileAction(action, instance);
                break;

            case 'IntegrationAction':
                await this.executeIntegrationAction(action as IntegrationAction, instance, entryContext);
                break;

            default:
                console.warn(`⚠️  Unknown action type: ${(action as any).type}`);
        }
    }

    /**
     * Execute IntegrationAction - runs a flow of a configured integration
     * tool. The IntegrationManager is injected by the plugin
     * (vault.integrationManager); the HTTP transport lives plugin-side.
     */
    private async executeIntegrationAction(
        action: IntegrationAction,
        instance: Classe,
        entryContext?: any
    ): Promise<void> {
        const integrationManager = (this.vault as any).integrationManager;
        if (!integrationManager) {
            console.warn(
                '⚠️  IntegrationAction requires an IntegrationManager ' +
                '(vault.integrationManager) provided by the plugin'
            );
            return;
        }

        // Les valeurs `with` peuvent référencer l'entrée cliquée via
        // {entry.champ} (bouton par entrée d'une ObjectProperty)
        const withValues: Record<string, any> = {};
        for (const [key, value] of Object.entries(action.with || {})) {
            withValues[key] = (typeof value === 'string')
                ? value.replace(/\{entry\.([^{}]+)\}/g, (_match, path: string) => {
                    const entryValue = entryContext
                        ? (path.trim().split('.').reduce((obj: any, segment: string) => obj?.[segment], entryContext))
                        : undefined;
                    return (entryValue === undefined || entryValue === null) ? '' : String(entryValue);
                })
                : value;
        }

        const result = await integrationManager.executeFlow(action.tool, action.flow, {
            instance,
            with: withValues,
            ...(action.writeBack ? { writeBack: action.writeBack } : {})
        });

        if (action.assign && result !== null && result !== undefined) {
            await instance.updatePropertyValue(action.assign, result);
        }
    }

    /**
     * Execute UpdatePropertyAction - sets the value of a property
     */
    private async executeUpdatePropertyAction(
        action: UpdatePropertyAction,
        instance: Classe
    ): Promise<void> {
        await instance.updatePropertyValue(action.property, action.value);
    }

    /**
     * Execute UpdateClassAction - changes the class of an instance
     */
    private async executeUpdateClassAction(
        action: UpdateClassAction,
        instance: Classe
    ): Promise<void> {
        const file = instance.getFile();
        if (!file) {
            throw new Error('Instance has no file');
        }

        const currentClass = await file.getClassePropertyValue();
        const newClass = action.newClass;

        if (currentClass === newClass) {
            return;
        }


        try {
            // Update the Classe property via the instance so updateParentFolder() runs
            const settings = this.vault.app.getSettings();
            const classePropertyName = settings.classePropertyName || 'Classe';
            
            await instance.updatePropertyValue(classePropertyName, newClass);
            
            
            // Update the Vault cache with a new instance of the correct class
            const filePath = file.getPath();
            const factory = this.vault.getDynamicClassFactory();
            
            if (factory && filePath) {
                try {
                    // Get the new class constructor
                    const newClassConstructor = await factory.getClass(newClass);
                    
                    // Update file metadata from data (if available)
                    await this.vault.updateFileFromData(file as IFile, newClass);
                    
                    // Create new instance with the correct class type
                    // Data will be loaded by the class constructor if needed
                    const newInstance = new newClassConstructor(this.vault, file);
                    
                    // Update the Vault cache
                    (this.vault as any).files[filePath] = newInstance;
                    
                } catch (error) {
                    console.warn(`⚠️  Could not update Vault cache:`, error);
                }
            }
            
            // Trigger display refresh only if this is the current file
            const currentFile = this.vault.app.getCurrentFile();
            if (currentFile && currentFile.path === filePath) {
                this.vault.app.needDisplayRefresh();
            }
        } catch (error) {
            console.error(`❌ Error updating class:`, error);
            throw error;
        }
    }

    /**
     * Execute CreateFileAction - creates a new file
     */
    private async executeCreateFileAction(
        action: CreateFileAction,
        instance: Classe
    ): Promise<void> {

        try {
            // Get the class constructor from dynamic factory
            const factory = this.vault.getDynamicClassFactory();
            if (!factory) {
                throw new Error('DynamicClassFactory not found');
            }
            
            const classConstructor = await factory.getClass(action.className);
            if (!classConstructor) {
                throw new Error(`Class ${action.className} not found`);
            }

            const file = instance.getFile();
            const currentName = file ? file.basename : '';

            // Process file name with placeholders
            let fileName = action.name || `New ${action.className}`;
            if (fileName.includes('{')) {
                const processedName = await TemplateEngine.processTemplateFromInstance(
                    fileName,
                    instance,
                    currentName
                );
                if (processedName) {
                    fileName = processedName;
                }
            }

            // Process all property values with placeholders
            const processedProperties: { [key: string]: any } = {};
            if (action.properties) {
                for (const [propName, propValue] of Object.entries(action.properties)) {
                    // Treat property values as template expressions
                    if (typeof propValue === 'string') {
                        processedProperties[propName] = await TemplateEngine.processTemplateFromInstance(
                            propValue,
                            instance,
                            currentName
                        );
                    } else {
                        processedProperties[propName] = propValue;
                    }
                }
            }

            // Prepare args with properties - Vault will handle populate and property updates
            const args: any = {};
            if (Object.keys(processedProperties).length > 0) {
                args.properties = processedProperties;
            }

            // Create the file - Vault will handle populate and property injection
            const newFile = await this.vault.createFile(classConstructor, fileName, args);
            
            if (!newFile) {
                throw new Error('File creation returned null');
            }

            // Open the newly created file
            await this.vault.app.open(newFile.path);

        } catch (error) {
            console.error(`❌ Error creating file:`, error);
            throw error;
        }
    }

    /**
     * Execute RenameFileAction - renames the file based on a template
     */
    private async executeRenameFileAction(
        action: RenameFileAction,
        instance: Classe
    ): Promise<void> {

        try {
            const file = instance.getFile();
            if (!file) {
                throw new Error('Instance has no file');
            }

            // Generate new filename from template
            const newFileName = await this.generateFileName(action.template, instance);
            if (!newFileName) {
                return;
            }

            // Apply name normalization if configured ("jean.dupont" -> "Jean Dupont")
            const finalFileName = action.normalize
                ? this.normalizeFileName(newFileName, action.normalize === true ? {} : action.normalize)
                : newFileName;
            if (!finalFileName) {
                return;
            }

            const currentPath = file.getPath();
            const currentFileName = file.basename;

            // Don't rename if the name is already correct
            if (currentFileName === finalFileName) {
                return;
            }

            // Build new path (a file at vault root has no parent folder:
            // no leading '/' which Obsidian's APIs don't resolve)
            const parentPath = currentPath.includes('/')
                ? currentPath.substring(0, currentPath.lastIndexOf('/'))
                : '';
            const newPath = parentPath
                ? `${parentPath}/${finalFileName}.md`
                : `${finalFileName}.md`;

            // Check if target file already exists (and it's not the same file)
            const targetExists = await this.vault.app.getFile(newPath);
            if (targetExists && targetExists.path !== currentPath) {
                console.warn(`❌ Cannot rename: file already exists at ${newPath}`);
                return;
            }

            // Rename the file
            await this.vault.app.move(file.getFile(), newPath);

            // Update internal file reference
            const newFile = await this.vault.app.getFile(newPath);
            if (newFile && !this.vault.app.isFolder(newFile as any)) {
                const fileInstance = new (await import('../vault/File')).File(this.vault, newFile as any);
                instance.setFile(fileInstance);
            }
        } catch (error) {
            console.error(`❌ Error renaming file:`, error);
            throw error;
        }
    }

    /**
     * Generate filename from template
     * Uses TemplateEngine to replace placeholders with property values
     */
    private async generateFileName(template: string, instance: Classe): Promise<string | null> {
        const file = instance.getFile();
        if (!file) return null;

        // Template "{current}" alone means "the current filename": return the
        // basename directly. TemplateEngine would resolve it as a wiki link
        // ("[[path|name]]"), which is meant for FileProperty assignments,
        // not for filenames.
        if (template.trim() === '{current}' || template.trim() === 'current') {
            return this.sanitizeFileName(file.basename);
        }

        // Process template using TemplateEngine
        const fileName = await TemplateEngine.processTemplateFromInstance(
            template,
            instance,
            file.basename // Current filename for {current} placeholder
        );

        if (!fileName) {
            return null;
        }

        // Sanitize the final filename
        const sanitized = this.sanitizeFileName(fileName);
        return sanitized;
    }

    /**
     * Normalize a filename into "Prénom Nom" form:
     * - replaces each separator and any whitespace run by a single space
     * - trims, and optionally capitalizes each part ("jean" -> "Jean")
     * - lowercases the rest of each part ("JEAN" -> "Jean")
     * @param name Filename to normalize (without extension)
     * @param options separators (default [".", "_", "-"]) and capitalizeEach (default true)
     */
    private normalizeFileName(name: string, options: NormalizeNameOptions): string {
        const separators = options.separators ?? ['.', '_', '-'];

        // Escape separators for use inside a regex character class
        const escaped = separators
            .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('');
        const pattern = escaped
            ? new RegExp(`[${escaped}\\s]+`, 'g')
            : /\s+/g;

        const spaced = name.replace(pattern, ' ').trim();
        if (options.capitalizeEach === false) {
            return spaced;
        }

        return spaced
            .split(' ')
            .map(part => {
                if (!part) return part;
                // Lowercase first, then capitalize the first letter of each
                // segment ("jean-pierre" -> "Jean-Pierre", "d'artagnan" -> "D'Artagnan")
                const lower = part.toLocaleLowerCase('fr-FR');
                return lower.replace(
                    /(^|[^\p{L}\p{N}])(\p{L})/gu,
                    (_m, boundary: string, letter: string) =>
                        boundary + letter.toLocaleUpperCase('fr-FR')
                );
            })
            .join(' ');
    }

    /**
     * Sanitize filename by removing invalid characters
     */
    private sanitizeFileName(name: string): string {
        return name.replace(/[<>:"/\\|?*]/g, '-').trim();
    }
}
