import { IFile, IFolder } from '../interfaces/IApp';
import { Vault } from './Vault';
import { Property } from '../properties/Property';
import { File } from './File';
import { Data } from './Data';
import { PropertyNavigator } from '../utils/PropertyNavigator';
import { jsonValuesEqual } from '../utils/Utils';

/**
 * Joint un dossier et un nom sans produire de slash initial quand le dossier
 * est vide (fichier à la racine). "/nom" ne se résout pas via getFile mais
 * Obsidian le normalise au rename, ce qui faisait échouer les déplacements
 * de parents situés à la racine ("Destination file already exists!").
 */
function joinFolderPath(folderPath: string, name: string): string {
    return folderPath ? `${folderPath}/${name}` : name;
}

export class Classe {
    protected static Properties: { [key: string]: Property } = {};
    public static parentPropertyName?: string;
    public static parentPropertyNames?: string[]; // Support multiple parent properties with fallback
    public static parentFolderName?: string; // Optional subfolder in parent where to place this file
    protected properties: Property[] = [];
    protected file?: File;
    public name: string = '';
    public icon: string = '';
    public template?: string;
    public data : Data | null = null;
    public displayConfig : any = {};
    /**
     * Notified (and awaited) by updatePropertyValue whenever a property value
     * actually changed. Lets display layers re-render only the widgets that
     * depend on the changed property (derived properties, formulas).
     */
    public onPropertyChanged?: (propertyName: string) => void | Promise<void>;
    
    constructor(protected vault: Vault, file ? : File, data ? : Data) {
        if (file) {
            this.setFile(file);
        }
        if (data) {
            this.data = data;
        }
    }

    getName(): string{ 
        // Retourne le nom du fichier (sans extension) si disponible, sinon le nom de la classe
        if (this.file) {
            return this.file.getName(false); // false = sans extension .md
        }
        return this.name || 'Unnamed';
    }
    
    getClassName(): string {
        // Retourne le nom de la classe 
        return this.name || this.constructor.name;
    }
    
    getVault(): Vault {
        return this.vault;
    }

    // Static method to access Properties from outside the class
    static getStaticProperties(): { [key: string]: Property } {
        return this.Properties;
    }
    
    // Property management
    addProperty(property: Property): void {
        this.properties.push(property);
    }
    
    /**
     * Get a property by name, checking aliases if not found
     * @param name Property name or alias
     * @returns Property if found, undefined otherwise
     */
    getProperty(name: string): Property | undefined {
        // First, try direct name match
        let property = this.properties.find(p => p.name === name);
        
        // If not found, check aliases
        if (!property) {
            property = this.properties.find(p => 
                p.aliases && p.aliases.includes(name)
            );
        }
        
        return property;
    }
    
    getProperties(): Property[] {
        return [...this.properties];
    }
    
    getAllProperties(): { [key: string]: Property } {
        const allProps: { [key: string]: Property } = {};
        for (const prop of this.properties) {
            allProps[prop.name] = prop;
        }
        return allProps;
    }
    
    // File operations
    setFile(file: File): void {
        // Track the path change so the Vault's classe cache can follow it:
        // a stale cache entry would cause the next getFromFile(newPath) to
        // create a second instance for this same file (split-brain between
        // the display widgets and the property-change listeners)
        const oldPath = this.file?.getPath();
        // Ensure file is always a File instance, not just an IFile object
        if (!(file instanceof File)) {
            this.file = new File(this.vault, file as any);
        } else {
            this.file = file;
        }
        const newPath = this.file.getPath();
        if (oldPath && newPath && oldPath !== newPath) {
            // ?. : tolère les mocks de vault partiels (tests) ; le Vault réel
            // a toujours la méthode
            this.vault.moveCachedClasse?.(oldPath, newPath);
        }
    }
    
    getFile(): File | undefined {
        return this.file;
    }

    getPath(): string | undefined {
        return this.file?.getPath();
    }
    
    async update(): Promise<void> {
        if (!this.file) return;
        
        // Update metadata
        await this.updateAllPropertiesMetadata();

        // Re-sort the file according to its parent (used by "Rafraichir l'objet"
        // to fix files that were created/imported in the wrong folder)
        await this.updateParentFolder();
    }
    
    async validate(): Promise<boolean> {
        // Validate all properties
        for (const property of this.properties) {
            const value = await this.getPropertyValue(property.name);
            if (!property.validate(value)) {
                return false;
            }
        }
        return true;
    }
    
    protected async generateTemplateContent(): Promise<string> {
        if (!this.template) return '';
        
        try {
            return await this.vault.app.getTemplateContent(this.template);
        } catch (error) {
            console.warn(`Template ${this.template} not found`);
            return '';
        }
    }
    
    // Metadata operations
    async getMetadata(): Promise<Record<string, any>> {
        if (!this.file) return {};
        return await this.vault.app.getMetadata(this.file);
    }
    
    async updateMetadata(metadata: Record<string, any>): Promise<void> {
        if (!this.file) return;

        // Get old metadata and parent property before update
        const oldMetadata = await this.getMetadata();
        const oldParentProperty = await this.getParentProperty();

        // Update metadata first
        await this.vault.app.updateMetadata(this.file, metadata);

        // Let updateParentFolder decide if it needs to do anything
        await this.updateParentFolder(oldMetadata, oldParentProperty, metadata);
    }
    
    async updatePropertyValue(propertyName: string, value: any): Promise<void> {
        // Get old metadata and parent property before update.
        // Deep-copy immediately so mutations below don't corrupt the "old" snapshot
        // that updateMetadata() will read back via this.getMetadata().
        const rawMetadata = await this.getMetadata() || {};
        const metadata = JSON.parse(JSON.stringify(rawMetadata));

        // Deep copy the old value to preserve it for comparison
        // Handle undefined/null values that can't be JSON stringified
        const oldValue = rawMetadata[propertyName] !== undefined && rawMetadata[propertyName] !== null
            ? JSON.parse(JSON.stringify(rawMetadata[propertyName]))
            : rawMetadata[propertyName];

        metadata[propertyName] = value;

        // No-op guard: writing an identical value still notifies the display,
        // which re-renders widgets that can re-fire their update callback with
        // the same value — the recipe for an infinite update loop. When the
        // value is unchanged, skip the write, the notification and the processes.
        // The comparison is CANONICAL: absent ≡ null ≡ "" - two update chains
        // alternating undefined and "" would otherwise ping-pong forever (each
        // form differs in raw JSON while being semantically the same empty value).
        if (jsonValuesEqual(oldValue, value)) {
            return;
        }

        await this.updateMetadata(metadata);

        // Refresh computed displays FIRST: the processes below (renames,
        // folder moves) can be slow, and the display must not wait for them
        if (this.onPropertyChanged) {
            await this.onPropertyChanged(propertyName);
        }
        await this.runProcesses('onPropertyChange', propertyName);
    }
    
    async getPropertyValue(propertyName: string, context?: any): Promise<any> {
        // Use PropertyNavigator for complex property paths (dot notation, array indexing, filters)
        if (propertyName.includes('.') || propertyName.includes('[')) {
            // Use provided context for $current support, fallback to this
            const propertyNavigator = new PropertyNavigator(this.vault, context || this);
            return await propertyNavigator.getNestedProperty(this, propertyName);
        }
        
        // Simple property - get from metadata
        const metadata = await this.getMetadata();
        return metadata[propertyName];
    }
    
    async setPropertyValue(propertyName: string, value: any): Promise<void> {
        const metadata = await this.getMetadata();
        metadata[propertyName] = value;
        await this.updateMetadata(metadata);
    }
    
    private async updateAllPropertiesMetadata(): Promise<void> {
        const metadata = await this.getMetadata();
        let hasChanges = false;
        
        for (const property of this.properties) {
            const currentValue = metadata[property.name];
            const validatedValue = property.validate(currentValue);
            
            if (validatedValue !== currentValue) {
                metadata[property.name] = validatedValue;
                hasChanges = true;
            }
        }
        
        if (hasChanges) {
            await this.updateMetadata(metadata);
        }
    }
    
    // Default Display methods
    async getDisplay(): Promise<HTMLElement> {
        const container = this.vault.app.createDiv('classe-display');
        
        // Add class header
        const header = this.vault.app.createDiv('classe-header');
        header.textContent = this.getClassName();
        if (this.icon) {
            this.vault.app.setIcon(header, this.icon);
        }
        container.appendChild(header);

        
        // Add properties - pass 'this' (the classe) instead of the file
        for (const property of this.properties) {
            const propertyDisplay = await property.getDisplay(this);
            container.appendChild(propertyDisplay);
        }
        
        return container;
    }
    
    // Factory method for creating instances
    static create(vault: Vault): Classe {
        throw new Error('Must implement create method in subclass');
    }
    
    // Utility methods
    protected sanitizeFileName(name: string): string {
        return name.replace(/[<>:"/\\|?*]/g, '-').trim();
    }
    

    
    protected async ensureFolder(folderPath: string): Promise<void> {
        try {
            await this.vault.app.createFolder(folderPath);
        } catch (error) {
            // Folder might already exist, which is fine
        }
    }
    
    // Parent-child relationship management
    /**
     * Get the parent property if configured for this class
     * Returns the first parent property that has a non-empty value
     */
    protected async getParentProperty(): Promise<Property | undefined> {
        const className = (this.constructor as typeof Classe).name;
        const parentPropNames = (this.constructor as typeof Classe).parentPropertyNames;
        const parentPropName = (this.constructor as typeof Classe).parentPropertyName;
        
        // Try multiple parent properties if configured
        if (parentPropNames && parentPropNames.length > 0) {
            for (const propName of parentPropNames) {
                const prop = this.getProperty(propName);
                if (prop) {
                    // Check if the property has a non-empty value by trying to get parent file
                    // This delegates the "emptiness" check to the property itself
                    const value = await this.getPropertyValue(propName);
                    if (value && 'getParentFile' in prop && typeof (prop as any).getParentFile === 'function') {
                        const parentFile = await (prop as any).getParentFile(value);
                        if (parentFile) {
                            return prop; // This property has a valid parent file
                        }
                    } else if (value) {
                        // For non-parent properties, just check if value exists
                        return prop;
                    }
                }
            }
            return undefined;
        }
        
        // Fallback to single parent property
        if (!parentPropName) {
            return undefined;
        }
        
        return this.getProperty(parentPropName);
    }
    
    /**
     * Get the parent file from the parent property value
     * Tries multiple parent properties with fallback if configured
     */
    protected async getParentFile(): Promise<File | undefined> {
        const parentProperty = await this.getParentProperty();
        if (!parentProperty || !this.file) {
            return undefined;
        }
        
        const parentValue = await this.getPropertyValue(parentProperty.name);
        if (!parentValue) {
            return undefined;
        }
        
        // Delegate to the property's getParentFile method if available
        if ('getParentFile' in parentProperty && typeof (parentProperty as any).getParentFile === 'function') {
            return await (parentProperty as any).getParentFile(parentValue);
        }
        
        return undefined;
    }

    /**
     * Le fichier ne peut pas être rangé par update/updateParentFolder : la
     * classe a une propriété parent configurée mais aucune ne résout vers
     * un fichier existant (ex: Action sans client). Utilisé par le plugin
     * pour distinguer "bien rangé / rien à faire" de "impossible à ranger"
     * dans la notice du "Rafraichir l'objet".
     */
    async hasUnresolvedParent(): Promise<boolean> {
        const parentProperty = await this.getParentProperty();
        if (!parentProperty) {
            return false; // pas de parent configuré : rien à signaler
        }
        const parentFile = await this.getParentFile();
        return !parentFile;
    }

    /**
     * Une propriété parent (config parents/parent) est renseignée avec une
     * valeur non vide — même si elle ne résout pas vers un fichier existant
     */
    private async hasParentPropertyWithValue(): Promise<boolean> {
        const candidates = this.getParentPropertyCandidates();
        for (const propName of candidates) {
            const prop = this.getProperty(propName);
            if (!prop) {
                continue;
            }
            const value = await this.getPropertyValue(propName);
            if (this.isNonEmptyValue(value)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Noms des propriétés parent candidates (config parents, repli sur
     * parent simple)
     */
    private getParentPropertyCandidates(): string[] {
        const parentPropNames = (this.constructor as typeof Classe).parentPropertyNames;
        if (parentPropNames && parentPropNames.length > 0) {
            return parentPropNames;
        }
        const parentPropName = (this.constructor as typeof Classe).parentPropertyName;
        return parentPropName ? [parentPropName] : [];
    }

    private isNonEmptyValue(value: any): boolean {
        if (value === null || value === undefined || value === '') {
            return false;
        }
        if (Array.isArray(value)) {
            return value.length > 0;
        }
        if (typeof value === 'object') {
            return Object.keys(value).length > 0;
        }
        return true;
    }

    /**
     * Le parent pointé par une propriété parent n'existe pas comme fiche :
     * s'il existe comme ENTRÉE dans les data de l'une des classes
     * autorisées par la propriété (ex : une commune de te38.json pointée
     * par postes[0].institution), on le matérialise comme une création
     * normale — createInstanceFromDataObject gère ses propres parents en
     * récursif — puis on renvoie son fichier.
     */
    private async materializeParentFromData(): Promise<File | undefined> {
        try {
            const factory = (this.vault as any).getDynamicClassFactory?.();
            if (!factory) {
                return undefined;
            }
            const configManager = factory.getConfigManager();

            for (const propName of this.getParentPropertyCandidates()) {
                const prop = this.getProperty(propName);
                if (!prop) {
                    continue;
                }
                const value = await this.getPropertyValue(propName);
                if (!this.isNonEmptyValue(value)) {
                    continue;
                }

                // Liens candidats : la propriété elle-même (file/multiFile)
                // ou sa première sous-propriété fichier (ObjectProperty,
                // ex : postes -> institution)
                const typedProp = prop as any;
                let rawLinks: any = value;
                let classes: string[] = typedProp.classes || [];
                if (typedProp.type === 'object') {
                    const values = Array.isArray(value) ? value : [value];
                    const firstObj = values.find((v: any) => v && typeof v === 'object' && !Array.isArray(v));
                    if (!firstObj) {
                        continue;
                    }
                    let nestedFileProp: any = null;
                    for (const nested of Object.values(typedProp.properties || {})) {
                        const np = nested as any;
                        if (np.type === 'file' || np.type === 'multiFile') {
                            nestedFileProp = np;
                            break;
                        }
                    }
                    if (!nestedFileProp) {
                        continue;
                    }
                    rawLinks = firstObj[nestedFileProp.name];
                    classes = nestedFileProp.classes || [];
                }

                const linkNames = this.extractLinkTargets(rawLinks);
                if (linkNames.length === 0 || classes.length === 0) {
                    continue;
                }

                // Classes autorisées + leurs sous-classes
                // (Institution, Lieu -> Commune...)
                const available = await configManager.getAvailableClasses();
                const searchClasses = await configManager.getExtendedClasses(classes, available);

                for (const linkName of linkNames) {
                    for (const className of searchClasses) {
                        const data = await configManager.loadClassData(className);
                        const entry = data.find((d: any) =>
                            d && (d.nom === linkName || d.name === linkName)
                        );
                        if (!entry) {
                            continue;
                        }
                        console.log(`[Parent] Matérialisation de "${linkName}" depuis les data ${className} (parent via ${propName})`);
                        await factory.createInstanceFromDataObject(className, entry, this.vault);
                        // Re-résoudre le lien : la fiche doit exister désormais
                        const classe = await this.vault.getFromLink(`[[${linkName}]]`);
                        if (classe?.getFile()) {
                            return classe.getFile();
                        }
                    }
                }
            }
        } catch (error) {
            console.warn('[Parent] Échec de la matérialisation du parent depuis les data :', error);
        }
        return undefined;
    }

    /**
     * Noms ciblés par des valeurs de liens brutes : "[[X]]" (alias inclus),
     * tableaux de liens, ou noms nus
     */
    private extractLinkTargets(raw: any): string[] {
        const targets: string[] = [];
        const push = (v: any) => {
            if (typeof v !== 'string') {
                return;
            }
            const trimmed = v.trim();
            if (!trimmed) {
                return;
            }
            const match = trimmed.match(/^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/);
            const target = (match ? match[1] : trimmed).trim();
            if (target) {
                targets.push(target);
            }
        };
        if (Array.isArray(raw)) {
            raw.forEach(push);
        } else {
            push(raw);
        }
        return targets;
    }

    /**
     * Get the parent Classe instance of this instance
     * Returns the parent as a Classe instance, or undefined if no parent exists
     */
    async getParent(): Promise<Classe | undefined> {
        const parentFile = await this.getParentFile();
        if (!parentFile) {
            return undefined;
        }
        
        try {
            const parentClasse = await this.vault.getFromFile(parentFile);
            return parentClasse || undefined;
        } catch (error) {
            console.warn(`Error loading parent class from file:`, error);
            return undefined;
        }
    }
    
 /**
     * Find all children of this file recursively
     * Always scans filesystem to ensure fresh data (avoids Obsidian API caching issues)
     * 
     * Checks two criteria for child files:
     * 1. Files in dedicated folder (same name as parent file)
     * 2. Files with parent property pointing to this file
     */
    protected async findChildren(): Promise<Classe[]> {
        if (!this.file) {
            return [];
        }

        // Une page contient ~10 items smartFilter children qui appellent
        // findChildren sur la même instance à chaque rendu : mémo borné au
        // read scope (invalidé au rendu suivant ou lors d'un déplacement).
        const childrenCacheKey = `findChildren:${this.file.getPath()}`;
        const cachedChildren = this.vault.getReadScopeCache?.(childrenCacheKey);
        if (cachedChildren) {
            return cachedChildren;
        }

        const children: Classe[] = [];
        
        // Filesystem scan for fresh data
        const allFiles = await this.vault.listFiles();
        const thisFileBaseName = this.file.getName(false);
        const thisFilePath = this.file.getPath();
        
        // Determine if this file has a dedicated folder
        const thisFileFolder = this.file.getFolderPath();
        const thisFileFolderName = thisFileFolder.substring(thisFileFolder.lastIndexOf("/") + 1);
        const hasOwnFolder = thisFileFolderName === thisFileBaseName;
        const dedicatedFolderPath = hasOwnFolder ? thisFileFolder : `${thisFileFolder}/${thisFileBaseName}`;
        
        for (const file of allFiles) {
            // Skip the current file
            if (file.path === thisFilePath) {
                continue;
            }

            // Skip non-markdown files (config files, etc.)
            if (!file.path.endsWith('.md')) {
                continue;
            }

            const fileFolder = file.path.substring(0, file.path.lastIndexOf('/'));
            
            // Check if file is in our dedicated folder (or subdirectories)
            const isInDedicatedFolder = fileFolder === dedicatedFolderPath || fileFolder.startsWith(dedicatedFolderPath + '/');
            
            let isChild = false;
            
            if (isInDedicatedFolder) {
                // File is in dedicated folder - it's a child
                isChild = true;
            } else {
                // Check if file has a parent property pointing to this file
                try {
                    const metadata = await this.vault.app.getMetadata(file);
                    // Perf : les noms des propriétés de type fichier sont une
                    // donnée PAR CLASSE — Vault.getFileTypePropertyNames les
                    // mémoïse. Plus d'instanciation d'une classe par fichier
                    // du vault pour sonder les liens parent.
                    let filePropNames: string[] | undefined;
                    if (typeof (this.vault as any).getFileTypePropertyNames === 'function') {
                        filePropNames = await this.vault.getFileTypePropertyNames(file);
                    } else {
                        // Vault partiellement mocké (tests) : ancien chemin
                        const childClasse = await this.vault.createClasse(file, false);
                        filePropNames = (childClasse?.getProperties() || [])
                            .filter((property: any) => property.type === 'file')
                            .map((property: any) => property.name);
                    }

                    for (const propName of filePropNames) {
                        const propValue = metadata?.[propName];
                        if (!propValue || typeof propValue !== 'string') continue;

                        const linkMatch = propValue.match(/\[\[([^\]|]+)/);
                        if (linkMatch?.[1]) {
                            const parentLink = linkMatch[1].trim().replace('.md', '');
                            const parentBaseName = parentLink.includes('/')
                                ? parentLink.split('/').pop()?.replace('.md', '') || ''
                                : parentLink;

                            if (parentBaseName === thisFileBaseName) {
                                isChild = true;
                                break;
                            }
                        }
                    }
                } catch (e) {
                    // Can't create classe, skip this file
                }
            }
            
            if (isChild) {
                try {
                    // Chargement d'un enfant existant : pas une création,
                    // pas de processes onCreate en cascade
                    const childClasse = await this.vault.createClasse(file, false);
                    if (childClasse) {
                        children.push(childClasse);
                    }
                } catch (e) {
                    // Skip files that can't be loaded as classes
                }
            }
        }
        
        this.vault.setReadScopeCache?.(childrenCacheKey, children);
        return children;
    }    
    /**
     * Helper method to recursively process children array without infinite loops
     */
    private async processChildrenRecursive(items: (IFile | IFolder)[], result: Classe[]): Promise<void> {
        for (const item of items) {
            // Check if it's a file (has basename and extension)
            if ('basename' in item && 'extension' in item) {
                // Skip non-markdown files
                const file = item as IFile;
                if (!file.path.endsWith('.md')) {
                    continue;
                }
                
                // It's a file - try to create a Classe from it
                try {
                    const classe = await this.vault.getFromFile(file);
                    if (classe) {
                        result.push(classe);
                    }
                } catch (e) {
                    // Skip files that can't be loaded as classes
                }
            } else {
                // It's a folder - process its children if available
                const folder = item as IFolder;
                if (folder.children && folder.children.length > 0) {
                    await this.processChildrenRecursive(folder.children, result);
                }
            }
        }
    }

    /**
     * Move children files to the target folder recursively
     * If a child has its own children, create a dedicated subfolder for it
     */
    protected async moveChildrenToFolder(targetFolderPath: string): Promise<void> {
        const children = await this.findChildren();
        
        for (const child of children) {
            const childFile = child.getFile();
            if (!childFile) {
                continue;
            }

            const childBaseName = childFile.getName(false);
            
            // Check if this child has its own children
            const grandchildren = await child.findChildren();
            const hasGrandchildren = grandchildren.length > 0;
            
            let childTargetFolder: string;
            
            if (hasGrandchildren) {
                // Child has children, needs its own dedicated folder
                childTargetFolder = `${targetFolderPath}/${childBaseName}`;
                
                // Ensure the dedicated folder exists
                const dedicatedFolder = await this.vault.app.getFile(childTargetFolder);
                if (!dedicatedFolder) {
                    await this.ensureFolder(childTargetFolder);
                }
            } else {
                // Child has no children, put it directly in target folder
                childTargetFolder = targetFolderPath;
            }
            
            const currentChildFolder = childFile.getFolderPath();
            
            // Only move if not already in correct folder
            if (currentChildFolder !== childTargetFolder) {
                // Capture du chemin d'avant déplacement : File.move mute la
                // référence, setFile seul ne re-clerait pas l'entrée du cache
                const childPreMovePath = childFile.getPath();
                await childFile.move(childTargetFolder, childFile.getName());
                
                // Reload the child's file object
                const newFilePath = `${childTargetFolder}/${childFile.getName()}`;
                const reloadedFile = await this.vault.app.getFile(newFilePath);
                if (reloadedFile && 'extension' in reloadedFile) {
                    child.setFile(new File(this.vault, reloadedFile as IFile));
                }
                this.vault.moveCachedClasse?.(childPreMovePath, child.getFile()?.getPath() ?? childPreMovePath);

                // Recursively move this child's children to its folder
                await child.moveChildrenToFolder(childTargetFolder);
            } else {
                // Even if already in folder, check its children
                await child.moveChildrenToFolder(childTargetFolder);
            }
        }
    }
    
    /**
     * Update the parent folder structure for this file
     * - If parent doesn't have a folder, create one with parent's name
     * - Move parent file into its folder
     * - Move this (child) file into parent's folder
     * - Recursively move all children of this file to the parent's folder
     */
    protected async updateParentFolder(oldMetadata?: Record<string, any>, oldParentProperty?: Property, newMetadata?: Record<string, any>): Promise<void> {
        if (!this.file) {
            return;
        }
        // Holds the File already resolved from the NEW value during the validation block
        // below. Reusing it at the bottom avoids a second getMetadata() call which may
        // return a stale (pre-write) cache value and cause the file to move to the OLD parent.
        let resolvedParentFile: File | undefined;
        // If called with old values, check if we actually need to update
        if (oldMetadata && oldParentProperty !== undefined) {
            const currentParentProperty = await this.getParentProperty();
            
            // Case 1: Parent property changed (e.g., from postes to institution)
            if (oldParentProperty?.name !== currentParentProperty?.name) {
                // Continue with folder update
            }
            // Case 2: Same parent property, check if value changed
            else if (currentParentProperty) {
                // Use the explicitly-passed newMetadata when available (avoids stale cache reads).
                // Fallback to this.getMetadata() only when called without the new metadata argument.
                const resolvedNewMetadata = newMetadata ?? await this.getMetadata();
                const oldValue = oldMetadata[currentParentProperty.name];
                const newValue = resolvedNewMetadata[currentParentProperty.name];
                
                // Use deep comparison for complex objects (arrays, objects)
                // JSON.stringify comparison handles nested objects and arrays properly
                const valuesUnchanged = JSON.stringify(oldValue) === JSON.stringify(newValue);
                
                // Resolve the parent file from the NEW value whenever possible.
                // Store the result in resolvedParentFile so we can reuse it below
                // instead of calling this.getParentFile() which may read a stale cache.
                if ('getParentFile' in currentParentProperty && typeof (currentParentProperty as any).getParentFile === 'function') {
                    resolvedParentFile = await (currentParentProperty as any).getParentFile(newValue);
                }
                
                if (valuesUnchanged) {
                    if (!resolvedParentFile) {
                        // Parent value cannot be resolved to a file: nothing to sort against
                        return;
                    }
                    
                    // Quick placement check WITHOUT the expensive findChildren scan:
                    // skip only if the file already lives under the parent's dedicated folder.
                    const parentFolderPath = resolvedParentFile.getFolderPath();
                    const parentBaseName = resolvedParentFile.getName(false);
                    const currentParentFolderName = parentFolderPath.substring(parentFolderPath.lastIndexOf("/") + 1);
                    const parentDedicatedFolderPath = currentParentFolderName === parentBaseName
                        ? parentFolderPath
                        : joinFolderPath(parentFolderPath, parentBaseName);
                    
                    if (this.file && this.file.getFolderPath().startsWith(parentDedicatedFolderPath)) {
                        return;
                    }
                    
                    // Value unchanged but the file is misplaced (imported, moved manually,
                    // or sorted under a previous parent): continue to the full folder
                    // verification below, which only moves when needed.
                } else {
                    if (!resolvedParentFile) {
                        return;
                    }
                }
            } else {
                // No parent property, nothing to do
                return;
            }
        }
        
        // Use the parent file already resolved from the new value if available.
        // Falling back to this.getParentFile() handles callers that don't pass oldMetadata
        // (e.g. onCreate / onUpdate) where no pre-validated value exists yet.
        let parentFile = resolvedParentFile ?? await this.getParentFile();
        if (!parentFile) {
            // Le parent n'existe pas comme fiche : le matérialiser depuis
            // les data si l'une des classes autorisées par la propriété
            // parent contient une entrée à son nom (ex : commune te38.json
            // d'un délégué), comme une création normale
            parentFile = await this.materializeParentFromData();
            if (!parentFile) {
                // No parent configured or found
                return;
            }
        }
        
        const parentFolderPath = parentFile.getFolderPath();
        const parentBaseName = parentFile.getName(false);
        
        // Check if parent is already in a folder with its name
        const currentParentFolderName = parentFolderPath.substring(parentFolderPath.lastIndexOf("/") + 1);
        const parentIsInDedicatedFolder = currentParentFolderName === parentBaseName;
        
        let parentDedicatedFolderPath: string;
        
        if (parentIsInDedicatedFolder) {
            // Parent is already in its dedicated folder
            parentDedicatedFolderPath = parentFolderPath;
        } else {
            // Parent needs to be moved to a new dedicated folder
            parentDedicatedFolderPath = joinFolderPath(parentFolderPath, parentBaseName);
            
            const parentDedicatedFolder = await this.vault.app.getFile(parentDedicatedFolderPath);
            if (!parentDedicatedFolder) {
                await this.ensureFolder(parentDedicatedFolderPath);
            }
            
            // Move parent file into its own folder
            await parentFile.move(parentDedicatedFolderPath, parentFile.getName());
        }
        
        // Now determine where to move this child file
        // If this file has children, it needs its own dedicated folder
        // Otherwise, it can go directly in the parent's folder (or in a specified subfolder)
        const currentChildFolder = this.file.getFolderPath();
        const childBaseName = this.file.getName(false);
        
        // Find children BEFORE moving this file to know if we need a dedicated folder
        const children = await this.findChildren();
        const hasChildren = children.length > 0;
        
        // Check if a specific subfolder is configured for this class
        const parentFolderName = (this.constructor as typeof Classe).parentFolderName;
        
        let targetFolderPath: string;
        
        if (hasChildren) {
            // Child has children, so it needs its own dedicated folder inside parent's folder
            // If parentFolderName is specified, create the folder inside that subfolder
            if (parentFolderName) {
                const subfolderPath = `${parentDedicatedFolderPath}/${parentFolderName}`;
                await this.ensureFolder(subfolderPath);
                targetFolderPath = `${subfolderPath}/${childBaseName}`;
            } else {
                targetFolderPath = `${parentDedicatedFolderPath}/${childBaseName}`;
            }
            
            // Ensure the dedicated folder exists
            const dedicatedFolder = await this.vault.app.getFile(targetFolderPath);
            if (!dedicatedFolder) {
                await this.ensureFolder(targetFolderPath);
            }
        } else {
            // Child has no children
            if (parentFolderName) {
                // Put it in the specified subfolder
                targetFolderPath = `${parentDedicatedFolderPath}/${parentFolderName}`;
                await this.ensureFolder(targetFolderPath);
            } else {
                // Put it directly in parent's folder
                targetFolderPath = parentDedicatedFolderPath;
            }
        }
        
        if (currentChildFolder !== targetFolderPath) {
            const currentFolderName = currentChildFolder.substring(currentChildFolder.lastIndexOf("/") + 1);
            const fileHasDedicatedFolder = currentFolderName === childBaseName;
            
            if (fileHasDedicatedFolder && hasChildren) {
                // Move the entire folder (file + children) instead of just the file
                const sourceFolderPath = currentChildFolder;
                const newFolderPath = `${targetFolderPath}`;
                
                // Rename/move the folder using the vault's folder operations
                const folder = await this.vault.app.getFile(sourceFolderPath);
                if (folder && 'children' in folder) {
                    // Use the adapter's move method to move the entire folder
                    try {
                        // Si la destination existe déjà (reliquat d'un ancien
                        // rangement : dossier resté après un déplacement ou une
                        // suppression de fichier), le renommage échoue —
                        // Obsidian refuse d'écraser un chemin existant — et le
                        // "Rafraichir l'objet" ne faisait RIEN, erreur avalée.
                        // On fusionne à la place :
                        // - destination vide : on la supprime, le dossier est
                        //   renommé à sa place ;
                        // - destination non vide : on déplace chaque enfant
                        //   direct dedans, puis on supprime le dossier source
                        //   s'il est vide.
                        const existing = await this.vault.app.getFile(newFolderPath);
                        if (existing && 'children' in existing) {
                            if (!existing.children || existing.children.length === 0) {
                                await this.vault.app.delete(existing);
                                await this.vault.app.move(folder, newFolderPath);
                            } else {
                                for (const child of (folder as IFolder).children || []) {
                                    const childPath = child.path;
                                    const childName = childPath.substring(childPath.lastIndexOf('/') + 1);
                                    try {
                                        await this.vault.app.move(child, `${newFolderPath}/${childName}`);
                                    } catch (childMoveError) {
                                        console.error(`Error moving ${childPath} into existing folder ${newFolderPath}:`, childMoveError);
                                    }
                                }
                                // Supprimer le dossier source s'il est maintenant vide
                                const sourceAfter = await this.vault.app.getFile(sourceFolderPath);
                                if (sourceAfter && 'children' in sourceAfter && (!sourceAfter.children || sourceAfter.children.length === 0)) {
                                    try {
                                        await this.vault.app.delete(sourceAfter);
                                    } catch (deleteError) {
                                        console.error(`Error deleting empty source folder ${sourceFolderPath}:`, deleteError);
                                    }
                                }
                            }
                        } else {
                            await this.vault.app.move(folder, newFolderPath);
                        }
                    } catch (error) {
                        console.error(`Error moving folder: ${error}`);
                    }
                    
                    
                    // Update this.file reference to point to new location
                    // Capture the pre-move path BEFORE the move: the folder
                    // rename changes this file's real location without
                    // mutating this.file
                    const preMovePath = this.file.getPath();
                    const newFilePath = `${newFolderPath}/${this.file.getName()}`;
                    const reloadedFile = await this.vault.app.getFile(newFilePath);
                    if (reloadedFile && 'extension' in reloadedFile) {
                        // setFile (et non une assignation directe) : c'est le point
                        // unique qui appelle vault.moveCachedClasse pour faire suivre
                        // l'entrée du cache vault.files. Une assignation directe
                        // laisse le cache indexé sur l'ancien chemin (split-brain :
                        // deux instances pour un même fichier).
                        this.setFile(new File(this.vault, reloadedFile as IFile));
                    }
                    this.vault.moveCachedClasse?.(preMovePath, this.file.getPath());
                }
            } else {
                // Move just this file (no children or no dedicated folder)
                // Capture the pre-move path BEFORE File.move: it mutates the
                // internal reference, so setFile alone would see
                // oldPath === newPath and never re-key the cache entry
                const preMovePath = this.file.getPath();
                await this.file.move(targetFolderPath, this.file.getName());
                
                // Reload the file object from the new path to ensure all references are updated
                const newFilePath = `${targetFolderPath}/${this.file.getName()}`;
                const reloadedFile = await this.vault.app.getFile(newFilePath);
                if (reloadedFile && 'extension' in reloadedFile) {
                    // setFile (et non une assignation directe) : cf. commentaire
                    // de la branche dossier ci-dessus (cache split-brain)
                    this.setFile(new File(this.vault, reloadedFile as IFile));
                }
                this.vault.moveCachedClasse?.(preMovePath, this.file.getPath());
                
                // Move all children recursively to their proper folders
                // This handles creating dedicated folders for children with grandchildren
                await this.moveChildrenToFolder(targetFolderPath);
            }
        }
    }
    
    // Lifecycle hooks
    async onCreate(): Promise<void> {
        // Check if parent folder should be set up on creation
        
        // Auto-initialize IdProperty fields if they don't have values
        await this.initializeIdProperties();
        
        const parentProperty = await this.getParentProperty();
        if (parentProperty) {
            const parentValue = await this.getPropertyValue(parentProperty.name);
            if (parentValue) {
                // Parent property has a value, set up folder structure
                await this.updateParentFolder();
            }
        } else if (await this.hasParentPropertyWithValue()) {
            // Parent property filled in but resolving to no existing file
            // (ex : délégué d'une commune sans fiche) : updateParentFolder
            // tentera de matérialiser le parent depuis les data
            await this.updateParentFolder();
        }
        await this.migratePropertyAliases();

        // Run onCreate processes
        await this.runProcesses('onCreate');
    }
    
    async onUpdate(): Promise<void> {
        // Let updateParentFolder decide if it needs to do anything
        await this.updateParentFolder();

        // Validate and update file properties
        await this.validateAndUpdateFileProperties();

        // Run onUpdate processes
        await this.runProcesses('onUpdate');
    }
    
    async onDelete(): Promise<void> {
        // Run onDelete processes
        await this.runProcesses('onDelete');
        // Override in subclasses for additional pre-deletion logic
    }

    /**
     * Validate and update all file properties by delegating to each property's validateFileLinks method
     */
    protected async validateAndUpdateFileProperties(): Promise<void> {
        if (!this.file) return;

        const metadata = await this.getMetadata();
        let hasChanges = false;
        const updates: Record<string, any> = { ...metadata };

        for (const property of this.properties) {
            const currentValue = metadata[property.name];
            if (!currentValue) continue;

            // Delegate validation to the property itself
            const validatedValue = await property.validateFileLinks(currentValue);
            
            if (validatedValue !== null && validatedValue !== undefined) {
                // Update property with validated value
                updates[property.name] = validatedValue;
                hasChanges = true;
            }
            // Note: Keep properties with broken links (when validatedValue === undefined)
        }

        if (hasChanges) {
            await this.vault.app.updateMetadata(this.file.getFile(), updates);
        }
    }

    /**
     * Run configured processes for this instance
     * @param trigger The trigger type (onCreate, onUpdate, onDelete, onPropertyChange)
     * @param changedProperty Optional property name that triggered the process
     */
    private async runProcesses(trigger: 'onCreate' | 'onUpdate' | 'onDelete' | 'onPropertyChange', changedProperty?: string): Promise<void> {
        try {
            // Use Vault's ProcessManager singleton (handles config loading and caching)
            const processManager = this.vault.getProcessManager();
            await processManager.runProcesses(this.constructor.name, this, trigger, changedProperty);
        } catch (error) {
            console.error(`Error running processes for ${this.constructor.name}:`, error);
        }
    }

    /**
     * Initialize all IdProperty fields with UUIDs if they don't have values
     */
    protected async initializeIdProperties(): Promise<void> {
        if (!this.file) return;

        const metadata = await this.file.getMetadata();
        let hasChanges = false;

        for (const property of this.properties) {
            if (property.type === 'id' && !metadata[property.name]) {
                // IdProperty without a value - initialize it
                const uuid = await property.read(this);
                hasChanges = true;
            }
        }
    }

    /**
     * Migrate old property names to new ones based on aliases configuration.
     * This method runs only on onCreate to avoid repeated migrations.
     * Delegates the actual migration logic to Property and ObjectProperty classes.
     */
    protected async migratePropertyAliases(): Promise<void> {
        if (!this.file) return;

        const metadata = await this.file.getMetadata();
        const settings = this.vault.app.getSettings();
        const deleteAfterMigration = settings.deleteAliasesAfterMigration !== false; // Default: true

        let hasChanges = false;
        let updates: Record<string, any> = { ...metadata };

        // Delegate migration to each property
        for (const property of this.properties) {
            const result = property.migrateAliases(updates, deleteAfterMigration);
            if (result.hasChanges) {
                updates = result.updates;
                hasChanges = true;
            }
        }

        // Apply all changes at once using the app's updateMetadata
        if (hasChanges) {
            await this.vault.app.updateMetadata(this.file.getFile(), updates);
        }
    }
}
