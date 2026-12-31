import * as yaml from 'js-yaml';
import { Classe } from '../vault/Classe';
import { IApp, IFile } from '../interfaces/IApp';
import { AdressProperty } from '../properties/AdressProperty';
import { BooleanProperty } from '../properties/BooleanProperty';
import { ClasseProperty } from '../properties/ClasseProperty';
import { DateProperty } from '../properties/DateProperty';
import { EmailProperty } from '../properties/EmailProperty';
import { FileProperty } from '../properties/FileProperty';
import { FormulaProperty } from '../properties/FormulaProperty';
import { LinkProperty } from '../properties/LinkProperty';
import { MediaProperty } from '../properties/MediaProperty';
import { MultiFileProperty } from '../properties/MultiFileProperty';
import { MultiSelectProperty } from '../properties/MultiSelectProperty';
import { NameProperty } from '../properties/NameProperty';
import { NumberProperty } from '../properties/NumberProperty';
import { ObjectProperty } from '../properties/ObjectProperty';
import { PhoneProperty } from '../properties/PhoneProperty';
import { Property } from '../properties/Property';
import { RangeDateProperty } from '../properties/RangeDateProperty';
import { RatingProperty } from '../properties/RatingProperty';
import { SelectProperty } from '../properties/SelectProperty';
import { TextProperty } from '../properties/TextProperty';
import { TimeProperty } from '../properties/TimeProperty';
import { IdProperty } from '../properties/IdProperty';
import { Vault } from '../vault/Vault';
import { ClassConfig, PropertyConfig, PropertyTableRow } from './interfaces';


export class ConfigLoader {
    private configPath: string;
    private loadedConfigs: Map<string, ClassConfig> = new Map();
    public vault: Vault;

    constructor(configPath: string, vault: Vault) {
        this.configPath = configPath;
        this.vault = vault;
    }

    /**
     * Load a class configuration from YAML file
     */
    async loadClassConfig(className: string, isLoadingParent: boolean = false): Promise<ClassConfig> {

        if (this.loadedConfigs.has(className)) {
            const cached = this.loadedConfigs.get(className)!;
            return cached;
        }

        try {
            const configFilePath = `${this.configPath}/${className}.yaml`;
            let fileContent: string;
            let file = await this.vault.app.getFile(configFilePath);
            if (file && 'extension' in file) {
                // Try to read using vault adapter for plugin files
                try {
                    fileContent = await this.vault.app.readFile(file as IFile);
                } catch (error) {
                    // Fallback to vault API for files in the vault
                    const file = await this.vault.app.getFile(configFilePath);
                    if (!file || !('extension' in file)) {
                        throw new Error(`Configuration file not found: ${configFilePath}`);
                    }
                    fileContent = await this.vault.app.readFile(file);
                }
            } else {
                // If loading a parent class that doesn't exist, throw an error
                if (isLoadingParent) {
                    throw new Error(`Parent class configuration not found: ${className}`);
                }
                // If not found, create a default config file for the main class
                fileContent = yaml.dump({
                    name: className,
                    properties: {}
                });
            }
            
            const config = yaml.load(fileContent) as any;
            
            // Normaliser name → className et icon → classIcon pour compatibilité
            if (config.name && !config.className) {
                config.className = config.name;
            }
            if (config.icon && !config.classIcon) {
                config.classIcon = config.icon;
            }

            // Normaliser la section search : les chips en forme string deviennent
            // des objets { name } pour une consommation uniforme par le modal
            if (config.search && Array.isArray(config.search.properties)) {
                config.search.properties = config.search.properties.map((chip: any) =>
                    typeof chip === 'string' ? { name: chip } : chip
                );
            }
            
            // Vérifier que properties est un objet (le format liste n'est plus supporté)
            if (config.properties && Array.isArray(config.properties)) {
                throw new Error(`Configuration error for ${className}: properties must be an object, not an array. Please update your YAML configuration file.`);
            }
            
            // Handle class inheritance with extend
            if (config.extend) {
                const parentConfig = await this.loadClassConfig(config.extend, true);
                
                // Merge properties from parent (parent properties first, then child can override)
                const mergedProperties = {
                    ...parentConfig.properties,
                    ...(config.properties || {})
                };
                config.properties = mergedProperties;
                
                // Inherit other configurations if not explicitly set
                if (!config.parent && parentConfig.parent) {
                    config.parent = parentConfig.parent;
                }
                if (!config.parents && parentConfig.parents) {
                    config.parents = parentConfig.parents;
                }
                if (!config.populate && parentConfig.populate) {
                    config.populate = parentConfig.populate;
                }
                if (!config.display && parentConfig.display) {
                    config.display = parentConfig.display;
                }
                
            }
            

            this.loadedConfigs.set(className, config as ClassConfig);
            return config;
        } catch (error) {
            console.error(`Failed to load config for class ${className}:`, error);
            throw new Error(`Configuration not found for class: ${className}`);
        }
    }

    /**
     * Check if a class extends another class (directly or indirectly)
     * @param childClass The potential child class
     * @param parentClass The potential parent class
     * @returns true if childClass extends parentClass, false otherwise
     */
    async classExtends(childClass: string, parentClass: string): Promise<boolean> {
        // A class extends itself
        if (childClass === parentClass) {
            return true;
        }

        try {
            const config = await this.loadClassConfig(childClass);
            
            // No extend field = does not extend anything
            if (!config.extend) {
                return false;
            }

            // Check direct parent
            if (config.extend === parentClass) {
                return true;
            }

            // Check recursively up the inheritance chain
            return await this.classExtends(config.extend, parentClass);
        } catch (error) {
            // If class config not found, it doesn't extend the parent
            return false;
        }
    }

    /**
     * Get all classes (including those that extend) for a list of base classes
     * @param baseClasses Array of base class names
     * @param availableClasses Array of all available class names
     * @returns Array including base classes and all classes that extend them
     */
    async getExtendedClasses(baseClasses: string[], availableClasses: string[]): Promise<string[]> {
        const result = new Set<string>(baseClasses);

        // Check each available class to see if it extends any of the base classes
        for (const className of availableClasses) {
            for (const baseClass of baseClasses) {
                if (await this.classExtends(className, baseClass)) {
                    result.add(className);
                    break; // No need to check other base classes
                }
            }
        }

        return Array.from(result);
    }

    /**
     * Create a Property instance from configuration
     */
    createProperty(config: PropertyConfig): Property {
        const options: any = config.icon ? { icon: config.icon} : {};
        
        // Map 'static' from config to 'staticProperty' for the constructor
        if (config.static !== undefined) {
            options.staticProperty = config.static;
        }
        
        // Add title from config.title
        if (config.title) {
            options.title = config.title;
        }
        
        // Add tooltip from config.tooltip
        if (config.tooltip) {
            options.tooltip = config.tooltip;
        }
        
        // Add aliases from config.aliases
        if (config.aliases && Array.isArray(config.aliases)) {
            options.aliases = config.aliases;
        }
        
        // Add conditions from config.conditions (for FileProperty and MultiFileProperty)
        if (config.conditions && Array.isArray(config.conditions)) {
            options.conditions = config.conditions;
        }

        // Add derivedFrom from config.derivedFrom (for RangeDateProperty)
        if ((config as any).derivedFrom) {
            options.derivedFrom = (config as any).derivedFrom;
        }

        // Add defaultValue from config.defaultValue. Without this, the
        // Property instances never carry their default: PopulateManager
        // resolves defaults from the raw YAML config at file creation, but
        // ObjectProperty.addProperty (the + button of a list like "suivie")
        // goes through Property.getDefaultValue() and silently got ''.
        if (config.defaultValue !== undefined) {
            options.defaultValue = config.defaultValue;
        }

        // Use propertyKey as the name (metadata key)
        const propertyName = (config as any).propertyKey;
        
        switch (config.type) {
            case 'Property':
                return new Property(propertyName, this.vault, options);
            
            case 'FileProperty':
                return new FileProperty(propertyName, this.vault, config.classes || [], options);
            
            case 'MultiFileProperty':
                return new MultiFileProperty(propertyName, this.vault, config.classes || [], options);
            
            case 'SelectProperty':
                const selectOptions = (config.options || []).map((opt: any) => {
                    if (typeof opt === 'string') {
                        return { name: opt, color: '', aliases: [] };
                    }
                    // Handle object format with potential aliases
                    // YAML format: "Name" : ["alias1", "alias2"]
                    if (typeof opt === 'object' && !opt.name) {
                        // This is the case where YAML parses {"Name": ["alias1"]}
                        const key = Object.keys(opt)[0];
                        const aliases = opt[key];
                        return { 
                            name: key, 
                            color: '', 
                            aliases: Array.isArray(aliases) ? aliases : [] 
                        };
                    }
                    return { 
                        name: opt.name, 
                        color: opt.color || '',
                        aliases: opt.aliases || []
                    };
                });
                return new SelectProperty(propertyName, this.vault, selectOptions, options);
            
            case 'MultiSelectProperty':
                const multiSelectOptions = (config.options || []).map((opt: any) => {
                    if (typeof opt === 'string') {
                        return { name: opt, color: '', aliases: [] };
                    }
                    // Handle object format with potential aliases
                    // YAML format: "Name" : ["alias1", "alias2"]
                    if (typeof opt === 'object' && !opt.name) {
                        // This is the case where YAML parses {"Name": ["alias1"]}
                        const key = Object.keys(opt)[0];
                        const aliases = opt[key];
                        return { 
                            name: key, 
                            color: '', 
                            aliases: Array.isArray(aliases) ? aliases : [] 
                        };
                    }
                    return { 
                        name: opt.name, 
                        color: opt.color || '',
                        aliases: opt.aliases || []
                    };
                });
                return new MultiSelectProperty(propertyName, this.vault, multiSelectOptions, options);
            
            case 'EmailProperty':
                return new EmailProperty(propertyName, this.vault, options);
            
            case 'PhoneProperty':
                return new PhoneProperty(propertyName, this.vault, options);
            
            case 'LinkProperty':
                return new LinkProperty(propertyName, this.vault, options);
            
            case 'ObjectProperty':
                const objProperties: { [key: string]: Property } = {};
                if (config.properties) {
                    // Les propriétés sont toujours définies sous forme d'objet
                    for (const [key, propConfig] of Object.entries(config.properties)) {
                        // IMPORTANT: Créer une copie de propConfig pour éviter de partager la même référence
                        // entre plusieurs instances d'ObjectProperty
                        const propConfigCopy = JSON.parse(JSON.stringify(propConfig));
                        // Passer le key comme propertyKey pour que la propriété ait un nom
                        propConfigCopy.propertyKey = key;
                        objProperties[key] = this.createProperty(propConfigCopy);
                    }
                }
                // Ajouter le mode d'affichage et les options si spécifiées
                const objOptions: any = { ...options };
                if (config.display) {
                    objOptions.display = config.display;
                }
                if (config.displayContainer) {
                    objOptions.displayContainer = config.displayContainer;
                }
                if (config.allowMove !== undefined) {
                    objOptions.allowMove = config.allowMove;
                }
                if (config.appendFirst !== undefined) {
                    objOptions.appendFirst = config.appendFirst;
                }
                if (config.entryButtons) {
                    objOptions.entryButtons = config.entryButtons;
                }
                if (config.headerButtons) {
                    objOptions.headerButtons = config.headerButtons;
                }
                return new ObjectProperty(propertyName, this.vault, objProperties, objOptions);
            
            case 'RatingProperty':
                return new RatingProperty(propertyName, this.vault, options);
            
            case 'DateProperty': {
                // quickSelect contrôle les boutons de sélection rapide sous
                // le champ ; defaultValue est uniquement la valeur par défaut.
                // Avant, defaultValue servait aussi de liste de boutons (un
                // defaultValue "today" affichait un bouton en dessous du champ).
                const quickSelect = Array.isArray(config.quickSelect)
                    ? config.quickSelect
                    : (config.quickSelect ? [config.quickSelect] : []);
                return new DateProperty(propertyName,  this.vault, quickSelect, options);
            }
            
            case 'RangeDateProperty':
                return new RangeDateProperty(propertyName, this.vault, options);
            
            case 'TimeProperty':
                return new TimeProperty(propertyName, this.vault, options);
            
            case 'AdressProperty':
                return new AdressProperty(propertyName, this.vault, options);
            
            case 'ClasseProperty':
                return new ClasseProperty(propertyName, this.vault, config.icon || 'box');
            
            case 'NameProperty':
                return new NameProperty(this.vault);
            
            case 'TextProperty':
                return new TextProperty(propertyName, this.vault, options);
            
            case 'BooleanProperty':
                return new BooleanProperty(propertyName, this.vault, options);
            
            case 'NumberProperty':
                return new NumberProperty(propertyName, this.vault, config.unit || '', options);
            
            case 'SubClassProperty':
                // This will be handled separately in createSubClassProperty
                return new Property(propertyName, this.vault, options); // Placeholder


            case 'MediaProperty':
                return new MediaProperty(propertyName, this.vault, options);

            case 'IdProperty':
                return new IdProperty(propertyName, this.vault, options);

            case 'FormulaProperty':
                const formula = config.formula || config.defaultValue || '';
                return new FormulaProperty(propertyName, this.vault, formula,
                    config.children ? { ...options, children: true } : options);
            
            default:
                console.warn(`Unknown property type: ${config.type}, falling back to Property`);
                return new Property(propertyName, this.vault, options);
        }
    }

    /**
     * Create SubClass instances from configuration
     */
    /*
    createSubClasses(config: ClassConfig, parentClass: typeof Classe): SubClass[] {
        if (!config.subClassesProperty) {
            return [];
        }

        const subClasses: SubClass[] = [];
        const configLoader = this; // Reference to the current ConfigLoader instance
        
        for (const subClassConfig of config.subClassesProperty.subClasses) {
            // Create a dynamic SubClass
            class DynamicSubClass extends SubClass {
                public subClassName = subClassConfig.name;
                public subClassIcon = subClassConfig.icon || 'box';
                
                static Properties: { [key: string]: Property } = {};
                
                constructor(classe: typeof Classe, data: any = null) {
                    super(classe, data);
                    
                    // Initialize properties if defined
                    if (subClassConfig.properties && !Object.keys(DynamicSubClass.Properties).length) {
                        for (const [key, propConfig] of Object.entries(subClassConfig.properties)) {
                            DynamicSubClass.Properties[key] = configLoader.createProperty(propConfig);
                        }
                    }
                }

                getConstructor(): typeof DynamicSubClass {
                    return DynamicSubClass;
                }
            }
            
            subClasses.push(new DynamicSubClass(parentClass));
        }
        
        return subClasses;
    }*/

    /**
     * Create SubClassProperty from configuration
     *//*
    createSubClassProperty(config: ClassConfig, parentClass: typeof Classe): SubClassProperty | undefined {
        if (!config.subClassesProperty) {
            return undefined;
        }

        const subClasses = this.createSubClasses(config, parentClass);
        return new SubClassProperty(config.subClassesProperty.name, subClasses);
    }*/

    /**
     * Get all available class configurations
     *
     * Seuls les fichiers .yaml de PREMIER NIVEAU du dossier de config
     * sont des classes. Les sous-dossiers (Integrations/, Templates
     * devis/, data/...) contiennent d'autres fichiers de configuration
     * (intégrations d'outils, templates de devis...) : les charger
     * comme des classes casserait l'initialisation du vault.
     */
    async getAllClassNames(): Promise<string[]> {
        const prefix = this.configPath.replace(/\/+$/, '') + '/';
        const configFiles = (await this.vault.app.listFiles())
            .filter((file : IFile) =>
                file.path.startsWith(prefix) &&
                file.extension === 'yaml' &&
                // pas de sous-dossier : le chemin relatif ne contient pas de '/'
                !file.path.slice(prefix.length).includes('/'))
            .map(file => file.basename.replace('.yaml', ''));
        return configFiles;
    }

    /**
     * Parse une ligne de tableau de propriétés en PropertyConfig
     */
    private parseTableRowToPropertyConfig(row: PropertyTableRow): PropertyConfig {
        const config: PropertyConfig = {
            type: row.type,
            title: row.name,
            icon: row.icon,
            defaultValue: row.default
        };

        // Parser les classes (string séparé par virgules)
        if (row.classes) {
            config.classes = row.classes.split(',').map(c => c.trim());
        }

        // Parser les options (format "name1:color1,name2:color2")
        if (row.options) {
            config.options = row.options.split(',').map(opt => {
                const [name, color = ''] = opt.split(':').map(s => s.trim());
                return { name, color };
            });
        }

        // Autres attributs
        if (row.formula) {
            config.formula = row.formula;
        }
        
        if (row.display) {
            // Validate display mode
            if (row.display === 'object' || row.display === 'table' || row.display === 'tabs') {
                config.display = row.display;
            }
        }

        return config;
    }

    /**
     * Load data from JSON file for a class configuration
     */
    async loadClassData(className: string): Promise<any[]> {
        const config = await this.loadClassConfig(className);
        
        if (!config.data || config.data.length === 0) {
            return [];
        }

        const allData: any[] = [];
        
        for (const dataSource of config.data) {
            try {
                const dataFilePath = `${this.configPath}/${dataSource.file}`;
                const file = await this.vault.app.getFile(dataFilePath);
                
                if (!file) {
                    console.warn(`Data file not found: ${dataFilePath}`);
                    continue;
                }

                if (!('extension' in file)) {
                    console.warn(`Data path is a folder, not a file: ${dataFilePath}`);
                    continue;
                }

                const fileContent = await this.vault.app.readFile(file as IFile);
                const data = JSON.parse(fileContent);
                
                if (Array.isArray(data)) {
                    allData.push(...data);
                } else {
                    allData.push(data);
                }
            } catch (error) {
                console.error(`Failed to load data from ${dataSource.file}:`, error);
            }
        }

        return allData;
    }

    /**
     * Set the config path (useful when we need to update it)
     */
    setConfigPath(configPath: string): void {
        this.configPath = configPath;
    }
}