import { Vault } from '../vault/Vault';
import { ClassConfig, PropertyConfig, PopulateConfig } from './interfaces';
import { IApp } from '../interfaces/IApp';
import { Property } from '../properties/Property';
import { resolveNamedDefaultValue } from '../utils/Utils';

/**
 * PopulateManager handles prompting users for property values during file creation.
 * It supports FileProperty (selectFile), SelectProperty (selectFromList), 
 * MultiSelectProperty (selectFromList with multiple), BooleanProperty (Oui/Non),
 * and ObjectProperty (uses first FileProperty or SelectProperty found).
 */
export class PopulateManager {
    private vault: Vault;
    private app: IApp;
    private configCache: Map<string, ClassConfig> = new Map();

    constructor(vault: Vault) {
        this.vault = vault;
        this.app = vault.app;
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
     * Process all populate configurations for a class and return the populated values.
     * @param classNameOrConfig Name of the class to populate OR class configuration object (for tests)
     * @param existingProperties Optional object with properties already provided (from ProcessManager args)
     * @returns Object with property names as keys and populated values, or null if cancelled
     */
    async populateProperties(
        classNameOrConfig: string | ClassConfig,
        existingProperties?: { [key: string]: any },
        context?: any
    ): Promise<{ [key: string]: any } | null> {
        let classConfig: ClassConfig | null;

        if (typeof classNameOrConfig === 'string') {
            // Load from cache/factory
            classConfig = await this.getClassConfig(classNameOrConfig);
        } else {
            // Use provided config directly (for tests)
            classConfig = classNameOrConfig;
        }

        if (!classConfig || !classConfig.populate || classConfig.populate.length === 0) {
            return {};
        }

        // Resolve the entries marked `context` against the current note.
        // Mode 'auto': the value is pre-filled and the prompt skipped.
        // Mode 'current': the prompt stays open, pre-filled with the
        // current note (promptDefaults). Explicitly provided properties
        // always win over both.
        let contextValues: { [key: string]: any } = {};
        let resolvedChains = new Set<string>();
        let promptDefaults: { [key: string]: string } = {};
        if (context) {
            const contextResult = await this.resolveContextValues(classConfig, context, existingProperties);
            contextValues = contextResult.values;
            resolvedChains = contextResult.resolvedChains;
            promptDefaults = contextResult.promptDefaults;
            if (Object.keys(contextValues).length > 0) {
                existingProperties = { ...contextValues, ...(existingProperties || {}) };
            }
        }

        const populatedValues: { [key: string]: any } = {};

        for (const populateConfig of classConfig.populate) {
            // Skip properties that are already provided in existingProperties,
            // or whose chain was fully resolved from the context (the
            // pre-filled value may sit on a fallback property)
            if (existingProperties && populateConfig.property in existingProperties) {
                continue;
            }
            if (resolvedChains.has(populateConfig.property)) {
                continue;
            }

            const result = await this.populatePropertyWithFallback(classConfig, populateConfig, promptDefaults);

            // Handle required fields
            if (result === null && populateConfig.required) {
                return null; // Signal cancellation - caller will handle notice
            }

            // Store value if not null
            if (result !== null) {
                populatedValues[result.property] = result.value;
            }
        }

        return { ...contextValues, ...populatedValues };
    }

    /**
     * Populate a property with fallback support.
     * If the user cancels or doesn't provide a value, tries the fallback config if available.
     * promptDefaults: per-property default values from the context
     * (mode 'current'): the link whose property has an entry opens
     * pre-filled with it.
     * @param classConfig The class configuration
     * @param populateConfig The populate configuration (may include fallback)
     * @returns Object with property name and value, or null if cancelled and no fallback succeeds
     */
    private async populatePropertyWithFallback(
        classConfig: ClassConfig,
        populateConfig: PopulateConfig,
        promptDefaults?: { [key: string]: string }
    ): Promise<{ property: string; value: any } | null> {
        let currentConfig = populateConfig;

        while (currentConfig) {
            const defaultName = promptDefaults?.[currentConfig.property];
            const value = await this.populateProperty(classConfig, currentConfig, defaultName);
            
            // If we got a value, return it with the property name
            if (value !== null && value !== undefined && value !== '') {
                return { property: currentConfig.property, value };
            }
            
            // If no value and there's a fallback, try it
            if (currentConfig.fallback) {
                currentConfig = currentConfig.fallback;
            } else {
                // No more fallbacks, return null
                return null;
            }
        }
        
        return null;
    }

    /**
     * Resolve populate entries marked `context` against the current
     * note (the class instance the creation command was invoked from).
     * Each populate entry is resolved as a chain (entry, then its
     * fallback, then the fallback's fallback...): the first link marked
     * `context` whose accepted classes include the context's class
     * wins; deeper links are not evaluated.
     * - mode 'auto': the link value is pre-filled from the context and
     *   the whole chain's prompt is skipped
     * - mode 'current': the chain's prompt stays open, pre-filled with
     *   the context (promptDefaults, keyed by the matched link's
     *   property)
     * When no link matches, the normal prompt (and its fallback)
     * applies.
     */
    private async resolveContextValues(
        classConfig: ClassConfig,
        context: any,
        existingProperties?: { [key: string]: any }
    ): Promise<{
        values: { [key: string]: any };
        resolvedChains: Set<string>;
        promptDefaults: { [key: string]: string };
    }> {
        const values: { [key: string]: any } = {};
        const resolvedChains = new Set<string>();
        const promptDefaults: { [key: string]: string } = {};

        if (!classConfig.populate) {
            return { values, resolvedChains, promptDefaults };
        }

        const contextClassName = context?.constructor?.name;
        if (!contextClassName) {
            return { values, resolvedChains, promptDefaults };
        }

        for (const populateConfig of classConfig.populate) {
            if (existingProperties && populateConfig.property in existingProperties) {
                continue;
            }

            // Walk the chain: entry, then fallbacks. The first link
            // marked `context` that accepts the context's class wins;
            // deeper links are not evaluated.
            let currentConfig: PopulateConfig | undefined = populateConfig;
            while (currentConfig) {
                if (currentConfig.context !== 'current' && currentConfig.context !== 'auto') {
                    currentConfig = currentConfig.fallback;
                    continue;
                }

                const propertyConfig = classConfig.properties[currentConfig.property];
                if (!propertyConfig) {
                    break;
                }

                const contextFile = this.getContextFile(context);
                if (!contextFile) {
                    break;
                }

                const accepted = await this.isContextAccepted(propertyConfig, contextClassName);
                if (!accepted) {
                    currentConfig = currentConfig.fallback;
                    continue;
                }

                if (currentConfig.context === 'auto') {
                    // Direct creation: pre-fill the value, skip the prompt
                    const value = await this.resolveContextValueForProperty(propertyConfig, contextFile);
                    if (value !== null) {
                        values[currentConfig.property] = value;
                        resolvedChains.add(populateConfig.property);
                    }
                } else {
                    // Prompt pre-filled with the current note (Enter
                    // confirms, typing replaces)
                    promptDefaults[currentConfig.property] = this.getContextName(context);
                }
                break;
            }
        }

        return { values, resolvedChains, promptDefaults };
    }

    /**
     * The context's file, or null when the instance does not expose one.
     */
    private getContextFile(context: any): any | null {
        try {
            const file = typeof context.getFile === 'function' ? context.getFile() : null;
            return file || null;
        } catch (error) {
            return null;
        }
    }

    /**
     * Display name of the context's file (search query for the
     * pre-filled prompt).
     */
    private getContextName(context: any): string {
        const file = this.getContextFile(context);
        if (file && typeof file.getName === 'function') {
            return file.getName(false);
        }
        return '';
    }

    /**
     * Check whether the context's class is accepted by a link property
     * (FileProperty `classes`, or the first direct FileProperty of an
     * ObjectProperty).
     */
    private async isContextAccepted(propertyConfig: PropertyConfig, contextClassName: string): Promise<boolean> {
        switch (propertyConfig.type) {
            case 'FileProperty':
                return await this.isClassAccepted(propertyConfig.classes, contextClassName);
            case 'ObjectProperty': {
                const firstFileProp = this.findFirstDirectFileProperty(propertyConfig);
                return firstFileProp
                    ? await this.isClassAccepted(firstFileProp.config.classes, contextClassName)
                    : false;
            }
            default:
                return false;
        }
    }

    /**
     * Contextual value for a link property (mode 'auto'). FileProperty
     * takes the link directly; an ObjectProperty takes one entry whose
     * first direct FileProperty receives the link (same shape as the
     * prompt path).
     */
    private async resolveContextValueForProperty(
        propertyConfig: PropertyConfig,
        contextFile: any
    ): Promise<any | null> {
        const link = typeof contextFile.getLink === 'function' ? contextFile.getLink() : null;
        if (!link) {
            return null;
        }

        switch (propertyConfig.type) {
            case 'FileProperty':
                return link;

            case 'ObjectProperty': {
                const firstFileProp = this.findFirstDirectFileProperty(propertyConfig);
                if (!firstFileProp) {
                    return null;
                }
                const entry: any = {};
                for (const [key, config] of Object.entries(propertyConfig.properties || {})) {
                    entry[key] = key === firstFileProp.name
                        ? link
                        : (config.defaultValue || '');
                }
                return [entry];
            }

            default:
                // Unsupported for contextual pre-fill: normal prompt
                return null;
        }
    }

    /**
     * Find the first direct FileProperty of an ObjectProperty (nested
     * ObjectProperties are not resolved: those keep the normal prompt).
     */
    private findFirstDirectFileProperty(
        propertyConfig: PropertyConfig
    ): { name: string; config: PropertyConfig } | null {
        if (!propertyConfig.properties) {
            return null;
        }
        for (const [name, config] of Object.entries(propertyConfig.properties)) {
            if (config.type === 'FileProperty') {
                return { name, config };
            }
        }
        return null;
    }

    /**
     * Check whether a class is accepted by a link property: the accepted
     * set is the configured classes plus the classes that extend them.
     */
    private async isClassAccepted(classes: string[] | undefined, className: string): Promise<boolean> {
        if (!classes || classes.length === 0) {
            return false;
        }
        try {
            const extended = await this.vault.getExtendedClasses(classes);
            return extended.includes(className);
        } catch (error) {
            return false;
        }
    }

    /**
     * Populate a single property by prompting the user.
     * defaultName: optional pre-filled value (contextual creation, mode
     * 'current') shown as the initial selection.
     * @param classConfig The class configuration
     * @param populateConfig The populate configuration for this property
     * @returns The populated value, or null if cancelled
     */
    private async populateProperty(
        classConfig: ClassConfig,
        populateConfig: PopulateConfig,
        defaultName?: string
    ): Promise<any> {
        // Find the property configuration
        const propertyConfig = classConfig.properties[populateConfig.property];
        if (!propertyConfig) {
            console.error(`Property "${populateConfig.property}" not found in class config`);
            return null;
        }

        const title = populateConfig.required 
            ? `${populateConfig.title} (requis)` 
            : populateConfig.title;

        // Route to appropriate handler based on property type
        switch (propertyConfig.type) {
            case 'FileProperty':
                return this.populateFileProperty(propertyConfig, title, defaultName);

            case 'SelectProperty':
                return this.populateSelectProperty(propertyConfig, title);

            case 'MultiSelectProperty':
                return this.populateMultiSelectProperty(propertyConfig, title);

            case 'BooleanProperty':
                return this.populateBooleanProperty(propertyConfig, title);

            case 'ObjectProperty':
                return this.populateObjectProperty(propertyConfig, title, defaultName);

            default:
                console.warn(`Populate not supported for property type: ${propertyConfig.type}`);
                return null;
        }
    }

    /**
     * Populate a FileProperty using IApp.selectFile
     */
    private async populateFileProperty(
        propertyConfig: PropertyConfig,
        title: string,
        defaultName?: string
    ): Promise<string | null> {
        if (!propertyConfig.classes || propertyConfig.classes.length === 0) {
            console.error('FileProperty must have classes defined');
            return null;
        }

        try {
            // Get extended classes (includes classes that inherit from the specified ones)
            const classesToSelect = await this.vault.getExtendedClasses(propertyConfig.classes);

            const selectedFile = await this.app.selectFile(this.vault, classesToSelect, {
                hint: title,
                defaultValue: defaultName
            });

            if (!selectedFile) {
                return null; // User cancelled
            }

            // Return the link format [[FileName]]
            return selectedFile.getLink();
        } catch (error) {
            console.error('Error in populateFileProperty:', error);
            this.app.sendNotice('Erreur lors de la sélection du fichier');
            return null;
        }
    }

    /**
     * Populate a SelectProperty using IApp.selectFromList
     */
    private async populateSelectProperty(
        propertyConfig: PropertyConfig,
        title: string
    ): Promise<string | null> {
        if (!propertyConfig.options || propertyConfig.options.length === 0) {
            console.error('SelectProperty must have options defined');
            return null;
        }

        try {
            // Convert SelectOption[] to string[] if needed
            const options = propertyConfig.options.map(opt => 
                typeof opt === 'string' ? opt : opt.name
            );

            const selectedValue = await this.app.selectFromList(options, { 
                multiple: false,
                title 
            });

            // selectFromList returns string when multiple: false
            return (selectedValue as string) || null;
        } catch (error) {
            console.error('Error in populateSelectProperty:', error);
            this.app.sendNotice('Erreur lors de la sélection');
            return null;
        }
    }

    /**
     * Populate a MultiSelectProperty using IApp.selectFromList with multiple option
     */
    private async populateMultiSelectProperty(
        propertyConfig: PropertyConfig,
        title: string
    ): Promise<string[] | null> {
        if (!propertyConfig.options || propertyConfig.options.length === 0) {
            console.error('MultiSelectProperty must have options defined');
            return null;
        }

        try {
            // Convert SelectOption[] to string[] if needed
            const options = propertyConfig.options.map(opt => 
                typeof opt === 'string' ? opt : opt.name
            );

            const selectedValues = await this.app.selectFromList(options, {
                multiple: true,
                title
            });

            // selectFromList returns string[] when multiple: true
            return (selectedValues as string[]) || null;
        } catch (error) {
            console.error('Error in populateMultiSelectProperty:', error);
            this.app.sendNotice('Erreur lors de la sélection multiple');
            return null;
        }
    }

    /**
     * Populate a BooleanProperty using IApp.selectFromList
     */
    private async populateBooleanProperty(
        propertyConfig: PropertyConfig,
        title: string
    ): Promise<boolean | null> {
        try {
            const options = ['Oui', 'Non'];
            const selectedValue = await this.app.selectFromList(options, {
                multiple: false,
                title
            });

            if (!selectedValue) {
                return null; // User cancelled
            }

            return selectedValue === 'Oui';
        } catch (error) {
            console.error('Error in populateBooleanProperty:', error);
            this.app.sendNotice('Erreur lors de la sélection');
            return null;
        }
    }

    /**
     * Populate an ObjectProperty by using the first FileProperty or SelectProperty found
     * in its properties structure, recursively searching through nested ObjectProperties.
     * defaultName: pre-filled value passed to the first FileProperty
     * (contextual creation, mode 'current').
     */
    private async populateObjectProperty(
        propertyConfig: PropertyConfig,
        title: string,
        defaultName?: string
    ): Promise<any[] | null> {
        if (!propertyConfig.properties || Object.keys(propertyConfig.properties).length === 0) {
            console.error('ObjectProperty must have properties defined');
            return null;
        }

        // Recursively search for FileProperty or SelectProperty in the property tree
        const result = await this.findAndPopulateInObjectProperty(propertyConfig, title, defaultName);
        if (result.found) {
            return result.value;
        }

        console.warn('ObjectProperty must contain at least one FileProperty or SelectProperty for populate');
        return null;
    }

    /**
     * Recursively search through an ObjectProperty structure to find and populate
     * the first FileProperty or SelectProperty
     */
    private async findAndPopulateInObjectProperty(
        propertyConfig: PropertyConfig,
        title: string,
        defaultName?: string
    ): Promise<{ found: boolean; value: any[] | null }> {
        if (!propertyConfig.properties) {
            return { found: false, value: null };
        }

        // First pass: look for direct FileProperty or SelectProperty
        for (const [propName, subPropConfig] of Object.entries(propertyConfig.properties)) {
            if (subPropConfig.type === 'FileProperty') {
                const fileValue = await this.populateFileProperty(subPropConfig, title, defaultName);
                if (fileValue === null) {
                    return { found: true, value: null }; // User cancelled
                }
                
                // Build object with just this level's properties
                const obj: any = {};
                for (const [key, config] of Object.entries(propertyConfig.properties)) {
                    if (key === propName) {
                        obj[key] = fileValue;
                    } else {
                        obj[key] = config.defaultValue || '';
                    }
                }
                return { found: true, value: [obj] };
            } else if (subPropConfig.type === 'SelectProperty') {
                const selectValue = await this.populateSelectProperty(subPropConfig, title);
                if (selectValue === null) {
                    return { found: true, value: null }; // User cancelled
                }
                
                // Build object with just this level's properties
                const obj: any = {};
                for (const [key, config] of Object.entries(propertyConfig.properties)) {
                    if (key === propName) {
                        obj[key] = selectValue;
                    } else {
                        obj[key] = config.defaultValue || '';
                    }
                }
                return { found: true, value: [obj] };
            }
        }

        // Second pass: recursively search in nested ObjectProperties
        for (const [propName, subPropConfig] of Object.entries(propertyConfig.properties)) {
            if (subPropConfig.type === 'ObjectProperty') {
                const result = await this.findAndPopulateInObjectProperty(
                    subPropConfig,
                    title
                );
                if (result.found) {
                    // Wrap the result in the current level's structure
                    if (result.value === null) {
                        return { found: true, value: null };
                    }
                    
                    // Extract the nested object from array (it's always wrapped in array)
                    const nestedValue = result.value[0];
                    
                    // Build object with the nested value
                    const obj: any = {};
                    for (const [key, config] of Object.entries(propertyConfig.properties)) {
                        if (key === propName) {
                            obj[key] = nestedValue;
                        } else {
                            obj[key] = config.defaultValue || '';
                        }
                    }
                    return { found: true, value: [obj] };
                }
            }
        }

        return { found: false, value: null };
    }

    /**
     * Merge populated values with default values from class config.
     * Populated values take precedence over defaults.
     * @param classNameOrConfig Name of the class OR class configuration object (for tests)
     * @param populatedValues Values already populated from user
     * @returns Merged values with defaults applied
     */
    async mergeWithDefaults(
        classNameOrConfig: string | ClassConfig,
        populatedValues: { [key: string]: any }
    ): Promise<{ [key: string]: any }> {
        let classConfig: ClassConfig | null;
        
        if (typeof classNameOrConfig === 'string') {
            // Load from cache/factory
            classConfig = await this.getClassConfig(classNameOrConfig);
        } else {
            // Use provided config directly (for tests)
            classConfig = classNameOrConfig;
        }
        
        if (!classConfig) {
            return populatedValues;
        }
        const finalValues: { [key: string]: any } = {};

        // First, apply default values
        for (const [propName, propConfig] of Object.entries(classConfig.properties)) {
            if (propConfig.defaultValue !== undefined) {
                // Résoudre les valeurs par défaut nommées (defaultCommercial,
                // defaultAnimateur, personalName) depuis les réglages du vault
                const defaultValue = resolveNamedDefaultValue(this.vault, propConfig.defaultValue);
                if (defaultValue === undefined) {
                    continue;
                }
                // Pour ObjectProperty, normaliser {} en []
                if (propConfig.type === 'ObjectProperty') {
                    if (defaultValue && !Array.isArray(defaultValue) && typeof defaultValue === 'object') {
                        finalValues[propName] = [defaultValue];
                    } else if (!defaultValue) {
                        finalValues[propName] = [];
                    } else {
                        finalValues[propName] = defaultValue;
                    }
                } else {
                    // Résoudre via l'instance de propriété quand c'est possible :
                    // DateProperty y transforme "today"/"tomorrow" en date réelle
                    // (sinon le littéral finit dans le frontmatter et le renommage
                    // du fichier produit "today - xxx"), IdProperty génère un UUID.
                    // Seulement pour un défaut non vide : un défaut explicitement
                    // vide ('') doit le rester.
                    let finalValue = defaultValue;
                    if (defaultValue !== '' && defaultValue !== null) {
                        const property = this.createPropertyFromConfig(propName, propConfig);
                        if (property) {
                            const resolved = property.getDefaultValue();
                            if (resolved !== undefined && resolved !== null && resolved !== '') {
                                finalValue = resolved;
                            }
                        }
                    }
                    finalValues[propName] = finalValue;
                }
            }
        }

        // Then, override with populated values
        for (const [propName, value] of Object.entries(populatedValues)) {
            if (value !== null && value !== undefined) {
                finalValues[propName] = value;
            }
        }

        return finalValues;
    }

    /**
     * Instantiate a property from its config to resolve dynamic default
     * values (DateProperty: "today" -> real date; IdProperty: fresh UUID).
     * Returns null when the config loader is not reachable (no factory):
     * callers then fall back to the raw configured value.
     */
    private createPropertyFromConfig(propName: string, propConfig: PropertyConfig): Property | null {
        try {
            const factory = this.vault.getDynamicClassFactory?.();
            const configManager = factory?.getConfigManager?.();
            const configLoader = configManager?.['configLoader'];
            if (configLoader?.createProperty) {
                // Real configs carry their name (added at load time by the
                // ConfigLoader); tests and direct callers may omit it
                const configWithName = { name: propName, ...propConfig };
                return configLoader.createProperty(configWithName);
            }
        } catch (error) {
            // Fall back to the raw default value
        }
        return null;
    }

    /**
     * Merge data from JSON with existing file metadata, preserving existing values.
     * This is useful when converting a class and loading data from a JSON file.
     * @param className Name of the class
     * @param dataFromJson Data loaded from JSON file
     * @param existingMetadata Current metadata from the file
     * @returns Merged metadata (existing values take precedence)
     */
    async mergeDataWithMetadata(
        className: string,
        dataFromJson: { [key: string]: any },
        existingMetadata: { [key: string]: any }
    ): Promise<{ [key: string]: any }> {
        const classConfig = await this.getClassConfig(className);
        if (!classConfig) {
            return existingMetadata;
        }

        const mergedMetadata: { [key: string]: any } = { ...existingMetadata };
        const definedProperties = Object.keys(classConfig.properties);

        // Merge data from JSON, but only if the property doesn't exist or is empty in existing metadata
        for (const [key, value] of Object.entries(dataFromJson)) {
            // Skip special properties
            if (key === 'nom' || key === 'name' || key === 'type' || key === 'parent') {
                continue;
            }

            // Only merge properties that are defined in the class config
            if (!definedProperties.includes(key)) {
                continue;
            }

            // Only update if property doesn't exist or is empty in existing metadata
            const existingValue = existingMetadata[key];
            if (existingValue === undefined || existingValue === null || existingValue === '') {
                mergedMetadata[key] = value;
            }
            // If existing value is present, keep it (existing values take precedence)
        }

        return mergedMetadata;
    }
}
