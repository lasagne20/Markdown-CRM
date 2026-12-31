import { DynamicClassFactory } from "../Config/DynamicClassFactory";
import { PopulateManager } from "../Config/PopulateManager";
import { ProcessManager } from "../Config/ProcessManager";
import { ConditionManager } from "../Config/ConditionManager";
import { IApp, IFile, IFolder } from "../interfaces/IApp";
import { Classe } from "./Classe";
import { File } from "./File";
import { sanitizeFrontmatterValue } from "../utils/FrontmatterSanitizer";
import * as yaml from 'js-yaml';

export interface Settings {
  templateFolder: string;
  personalName : string;
  configPath?: string; // Path to YAML configuration files
  // Named default values (cf resolveNamedDefaultValue): one entry per
  // class, used by properties configured with default: "default<ClassName>"
  // (e.g. "defaultCommercial"). Legacy flat fields (defaultCommercial /
  // defaultAnimateur) are still read as a fallback.
  defaultByClass?: { [className: string]: string };
  defaultCommercial?: string;
  defaultAnimateur?: string;
}

export class Vault {
    /*
    Global Vault, with all informations
    */
    public app: IApp;
    
    public settings: Settings;
    public files: { [key: string]: Classe } = {};

    /**
     * Keep the classe cache in sync when a file moves: the entry indexed by
     * the old path must follow the new path. Without this, a renamed file
     * (e.g. by a title-generation process) would leave the cached instance
     * under the old path, and the next getFromFile(newPath) would create a
     * SECOND instance for the same file (widgets bound to one instance,
     * property-change listeners on the other).
     */
    moveCachedClasse(oldPath: string, newPath: string): void {
        const cached = this.files[oldPath];
        if (cached) {
            delete this.files[oldPath];
            this.files[newPath] = cached;
        }
        // A mutation during a read scope: the snapshots can no longer be
        // trusted, invalidate them immediately even scope-open
        this.listFilesSnapshot = null;
        this.linkResolutionSnapshot.clear();
    }

    /**
     * Report a file move that happened OUTSIDE the library (drag-drop in the
     * Obsidian file explorer, FileFolderManager renaming a folder-note's
     * folder, sync plugins...). The host must call this on its rename event:
     * without it, the cached classe instance keeps referencing the old path
     * and every subsequent property update writes to a ghost (the host's
     * updateMetadata throws "File not found") - the display then appears
     * frozen until the app is restarted.
     *
     * @param oldPath - Path of the file before the external move
     * @param newFile - The file object at its new location (IFile or File)
     */
    handleExternalRename(oldPath: string, newFile: IFile | File): void {
        const targets: Classe[] = [];

        // Instance cached under the old path (normal case)
        const direct = this.files[oldPath];
        if (direct) {
            targets.push(direct);
        }

        // Belt and braces: any cached instance still pointing at the old path
        // under a stale key (desync from an older bug)
        for (const inst of Object.values(this.files)) {
            if (!inst || inst === direct) continue;
            try {
                if (inst.getFile()?.getPath() === oldPath) {
                    targets.push(inst);
                }
            } catch {
                // instance without a valid file reference: nothing to update
            }
        }

        for (const inst of targets) {
            // setFile wraps a plain IFile and calls moveCachedClasse so the
            // cache entry follows the instance
            inst.setFile(newFile as File);
        }

        // Drop a stale key if no instance claimed it
        const leftover = this.files[oldPath];
        if (leftover) {
            try {
                if (leftover.getFile()?.getPath() === oldPath) {
                    delete this.files[oldPath];
                }
            } catch {
                delete this.files[oldPath];
            }
        }

        // The move invalidates any read-scope snapshot
        this.listFilesSnapshot = null;
        this.linkResolutionSnapshot.clear();
        this.readScopeCache.clear();
    }

    /**
     * Rewrite the wikilinks pointing to a renamed file, including the ones
     * Obsidian does NOT update automatically: links nested inside complex
     * YAML values (ObjectProperty entries such as `clients: [{client:
     * "[[Institutions/Old.md|Old]]"}]`). Obsidian only fixes body links and
     * simple frontmatter properties; nested links keep pointing to the old
     * path and the relation is lost.
     *
     * Matched link forms (alias, if any, is preserved; the .md extension is
     * kept only when the original link had one):
     *   - [[full/old/path.md|alias]] and [[full/old/path|alias]]
     *   - [[partial/old/path|alias]] — a segment suffix of the old path
     *     (Obsidian resolves partial paths by suffix): rewritten to the
     *     matching suffix of the new path
     *   - [[Old Name]] — name-only, rewritten to the new name; skipped
     *     when another file still carries the old name (ambiguous target)
     *
     * Only the files whose metadata actually changed are written back (via
     * app.updateMetadata, merged by the host).
     *
     * @param oldPath - Path of the file before the rename (with .md)
     * @param newPath - Path of the file after the rename (with .md)
     */
    async updateLinksOnRename(oldPath: string, newPath: string): Promise<void> {
        const stripMd = (p: string) => p.replace(/\.md$/i, '');
        const oldBase = stripMd(oldPath);
        const newBase = stripMd(newPath);
        const oldName = oldBase.substring(oldBase.lastIndexOf('/') + 1);
        const newName = newBase.substring(newBase.lastIndexOf('/') + 1);
        if (oldBase === newBase) {
            return;
        }

        const files = await this.listFiles();
        if (files.length === 0) {
            return;
        }

        // Name-only guard: after the rename, if another file still carries
        // the old name, a [[Old Name]] link is ambiguous — leave it alone
        let oldNameStillExists = false;
        for (const f of files) {
            if (stripMd(f.name || '') === oldName) {
                oldNameStillExists = true;
                break;
            }
        }

        /**
         * Map a bare link target (no alias, no [[ ]]) to its new form when
         * it refers to the renamed file; null when it does not.
         */
        const remapTarget = (rawTarget: string): string | null => {
            const bare = stripMd(rawTarget.trim());
            if (!bare) {
                return null;
            }
            // Full path
            if (bare === oldBase) {
                return newBase;
            }
            // Partial path: segment suffix of the old path -> same-depth
            // suffix of the new path (stays resolvable after the move)
            if (bare.includes('/') && oldBase.endsWith('/' + bare)) {
                const depth = bare.split('/').length;
                const segments = newBase.split('/');
                return segments.slice(-depth).join('/');
            }
            // Name-only
            if (bare === oldName && !oldNameStillExists) {
                return newName;
            }
            return null;
        };

        const linkRegex = /\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g;

        const rewriteString = (value: string): string => {
            if (!value.includes('[[')) {
                return value;
            }
            let changed = false;
            const result = value.replace(linkRegex, (full: string, target: string, alias: string) => {
                const newBare = remapTarget(target);
                if (newBare === null) {
                    return full;
                }
                changed = true;
                const ext = /\.md$/i.test(target.trim()) ? '.md' : '';
                return alias !== undefined
                    ? `[[${newBare}${ext}|${alias}]]`
                    : `[[${newBare}${ext}]]`;
            });
            return changed ? result : value;
        };

        const rewriteValue = (value: any): any => {
            if (typeof value === 'string') {
                return rewriteString(value);
            }
            if (Array.isArray(value)) {
                let changed = false;
                const mapped = value.map((v: any) => {
                    const r = rewriteValue(v);
                    if (r !== v) { changed = true; }
                    return r;
                });
                return changed ? mapped : value;
            }
            if (value && typeof value === 'object') {
                let changed = false;
                const out: any = {};
                for (const [k, v] of Object.entries(value)) {
                    const r = rewriteValue(v);
                    if (r !== v) { changed = true; }
                    out[k] = r;
                }
                return changed ? out : value;
            }
            return value;
        };

        for (const file of files) {
            // The renamed file itself cannot hold a stale link to itself
            // worth rewriting here; skip it
            if (file.path === newPath) {
                continue;
            }
            let metadata: any;
            try {
                metadata = await this.app.getMetadata(file);
            } catch {
                continue;
            }
            if (!metadata || typeof metadata !== 'object') {
                continue;
            }
            const rewritten = rewriteValue(metadata);
            if (rewritten !== metadata) {
                await this.app.updateMetadata(file, rewritten);
            }
        }
    }

    /**
     * Read scope : cache borné au rendu d'une page. Tant qu'au moins un
     * scope est ouvert, listFiles() sert un snapshot partagé (une seule
     * lecture de la propriété classe par fichier et par rendu) et
     * getFromLink() mémoïse ses résolutions, réussies comme échouées.
     * À la fermeture du dernier scope, tout est relâché : chaque nouveau
     * rendu relit le vault pour de vrai - aucune désynchro ne peut
     * survivre d'un rendu à l'autre.
     */
    private readScopeDepth = 0;
    private listFilesSnapshot: Promise<IFile[]> | null = null;
    private linkResolutionSnapshot = new Map<string, Classe | null>();
    // Cache générique borné au rendu : findChildren (~10 items smartFilter
    // children par page), formules write=false, etc. Même cycle de vie que
    // les snapshots ci-dessus.
    private readScopeCache = new Map<string, any>();
    // Noms des propriétés de type fichier par nom de classe : la sonde
    // findChildren n'instancie plus une classe par fichier du vault (donnée
    // par classe, invariable pendant la session).
    private fileTypePropertyNames = new Map<string, string[]>();

    /**
     * Valeur cachée pour la durée du rendu courant (read scope). Renvoie
     * undefined hors read scope ou pour une clé non calculée.
     */
    getReadScopeCache(key: string): any | undefined {
        if (this.readScopeDepth <= 0) {
            return undefined;
        }
        return this.readScopeCache.get(key);
    }

    setReadScopeCache(key: string, value: any): void {
        if (this.readScopeDepth > 0) {
            this.readScopeCache.set(key, value);
        }
    }

    /**
     * Noms des propriétés de type fichier de la classe du fichier donné,
     * mémoïsés par nom de classe (le premier fichier de chaque classe paie
     * l'instanciation, les suivants utilisent le cache).
     */
    async getFileTypePropertyNames(file: IFile): Promise<string[]> {
        const fileInstance = file instanceof File ? file : new File(this, file);
        let className: string | undefined;
        try {
            className = await fileInstance.getClassePropertyValue();
        } catch {
            return [];
        }
        if (!className) {
            return [];
        }
        const cached = this.fileTypePropertyNames.get(className);
        if (cached) {
            return cached;
        }
        let names: string[] = [];
        try {
            const classe = await this.createClasse(file, false);
            names = (classe?.getProperties() || [])
                .filter((property) => property.type === "file")
                .map((property) => property.name);
        } catch {
            names = [];
        }
        this.fileTypePropertyNames.set(className, names);
        return names;
    }

    beginReadScope(): void {
        this.readScopeDepth++;
    }

    endReadScope(): void {
        this.readScopeDepth = Math.max(0, this.readScopeDepth - 1);
        if (this.readScopeDepth === 0) {
            this.listFilesSnapshot = null;
            this.linkResolutionSnapshot.clear();
            this.readScopeCache.clear();
        }
    }

    async withReadScope<T>(work: () => Promise<T>): Promise<T> {
        this.beginReadScope();
        try {
            return await work();
        } finally {
            this.endReadScope();
        }
    }

    public static classes: { [key: string]: typeof Classe } = {};
    private static dynamicClassFactory: DynamicClassFactory | null = null;
    private static processManager: ProcessManager | null = null;
    private populateManager: PopulateManager; // Instance singleton per Vault
    public conditionManager: ConditionManager; // Instance per Vault
    private initialization: Promise<void>;

    constructor(app: IApp, settings: Settings) {
        this.app = app;
        this.settings = settings;
        // Repopulate the dynamic class registry (async — see initialize()).
        // Each new Vault clears the static registry, so classes removed
        // from the config folder do not survive a reload.
        this.initialization = this.initializeDynamicClasses();
        // Re-create the process manager: it caches class configs and must
        // follow the latest vault (a frozen static singleton kept serving
        // the pre-reload vault and its stale configs)
        Vault.processManager = new ProcessManager(this);
        // Initialize the populate manager (one per Vault instance)
        this.populateManager = new PopulateManager(this);
        // Initialize the condition manager (one per Vault instance)
        this.conditionManager = new ConditionManager(this);
    }

    /**
     * Wait for the dynamic class registry to be fully (re)populated.
     * Callers that create a Vault and then render views (plugin reload
     * button, plugin startup) must await this before reading
     * Vault.classes: the registry is repopulated asynchronously and is
     * empty/stale until this resolves.
     */
    async initialize(): Promise<void> {
        await this.initialization;
    }

    public getPath(): string {
        return this.app.getVaultPath();
    }

    public getName(): string {
        return this.app.getName();
    }


    private async initializeDynamicClasses() {
        // Replace the factory and clear the registry up front: classes
        // deleted from the config folder must not survive the reload
        const previousFactory = Vault.dynamicClassFactory;
        const configPath = this.settings.configPath || './config';
        const factory = new DynamicClassFactory(configPath, this);
        Vault.dynamicClassFactory = factory;
        Vault.classes = {};

        try {
            // Load available classes and populate the static classes object
            const availableClasses = await factory.getAvailableClasses();
            for (const className of availableClasses) {
                const dynamicClass = await factory.getClass(className);
                Vault.classes[className] = dynamicClass;
            }
        } catch (error) {
            console.error('Failed to initialize dynamic classes:', error);
        } finally {
            // Stop the previous factory's dynamic-data watchers: they hold
            // references to the pre-reload vault
            previousFactory?.dispose();
        }
    }

    getDynamicClassFactory(): DynamicClassFactory | null {
        return Vault.dynamicClassFactory;
    }

    getProcessManager(): ProcessManager {
        if (!Vault.processManager) {
            Vault.processManager = new ProcessManager(this);
        }
        return Vault.processManager;
    }

    getPopulateManager(): PopulateManager {
        return this.populateManager;
    }

    getPersonalName(){
        return this.settings.personalName
    }

    getClasseFromName(name: string) : typeof Classe{
        return Vault.classes[name]
    }

    async getAvailableClasses(): Promise<string[]> {
        if (Vault.dynamicClassFactory) {
            return await Vault.dynamicClassFactory.getAvailableClasses();
        }
        return Object.keys(Vault.classes);
    }

    /**
     * Get all instances of a specific class from the vault
     * @param className The name of the class to get instances for
     * @returns Array of Classe instances of the specified class
     */
    async getClassInstances(className: string): Promise<Classe[]> {
        // Mémoïsé par classe pour la durée du rendu courant (read scope) :
        // une condition relatedClass évaluée sur N instances (ex: chaque
        // Personne d'une table) rescannait sinon N fois le vault complet
        // pour la même classe liée — principale cause de freeze des blocs
        // crm-display.
        const cacheKey = `getClassInstances:${className}`;
        const cached = this.getReadScopeCache(cacheKey);
        if (cached) {
            return cached;
        }

        const instances: Classe[] = [];

        // List all files with a class property
        const allFiles = await this.listFiles();

        for (let i = 0; i < allFiles.length; i++) {
            // Céder le thread régulièrement (macrotask, pas microtask) :
            // sinon le scan synchrone de gros vaults gèle l'interface
            if (i > 0 && i % 100 === 0) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            // Get or create the Classe instance
            const instance = await this.getFromFile(allFiles[i]);

            if (instance && instance.getClassName() === className) {
                instances.push(instance);
            }
        }

        this.setReadScopeCache(cacheKey, instances);
        return instances;
    }

    /**
     * Get extended classes including classes that inherit from the specified ones.
     * @param baseClasses Base class names to expand
     * @returns Array of class names including base classes and their children
     */
    async getExtendedClasses(baseClasses: string[]): Promise<string[]> {
        try {
            const factory = this.getDynamicClassFactory();
            if (factory && typeof factory.getExtendedClasses === 'function') {
                const availableClasses = await this.getAvailableClasses();
                return await factory.getExtendedClasses(baseClasses, availableClasses);
            }
        } catch (error) {
            console.warn('Could not get extended classes:', error);
        }
        return baseClasses;
    }

    async listFiles(): Promise<IFile[]>{
        // Read scope actif : servir le snapshot partagé (copie par appel :
        // un appelant qui trie son résultat ne réordonne pas le snapshot)
        if (this.readScopeDepth > 0 && this.listFilesSnapshot) {
            return [...await this.listFilesSnapshot];
        }

        const promise = this.computeListFiles();
        if (this.readScopeDepth > 0) {
            this.listFilesSnapshot = promise;
            // Ne jamais cacher un échec : un retry doit relire
            promise.catch(() => {
                if (this.listFilesSnapshot === promise) {
                    this.listFilesSnapshot = null;
                }
            });
        }
        return promise;
    }

    private async computeListFiles(): Promise<IFile[]>{
        let files = await this.app.listFiles();
        const filtered: IFile[] = [];

        for (const file of files) {
            const fileInstance = new File(this, file);
            const classeValue = await fileInstance.getClassePropertyValue();
            if (classeValue) {
                filtered.push(file);
            }
        }

        return filtered;
    }

    readLinkFile(link: string, path = false): string {
        if (!link || typeof link !== "string") return "";
        
        // Match [[file|alias]] or [[file]]
        // Use non-greedy match up to the last | before ]]
        const match = link.match(/^\[\[(.*?)(?:\|([^\]]+?))?\]\]$/);
        if (match) {
            const fileName = match[1]?.trim();
            const alias = match[2]?.trim();
            if (path) {
                return /\.[^\/\\]+$/.test(fileName) ? fileName : `${fileName}.md`;
            } else {
                return alias ? alias : fileName.split("/").pop()?.replace(".md","") || "";
            }
        }
        // If not a wikilink, just return the trimmed link
        return link.trim();
    }

    async getFromLink(name: string, log=true) {
        if (!name) { return null; }

        // Read scope actif : chaque lien n'est résolu qu'une fois par rendu
        // (les liens cassés ne re-scannent plus le vault à chaque item)
        if (this.readScopeDepth > 0 && this.linkResolutionSnapshot.has(name)) {
            return this.linkResolutionSnapshot.get(name) ?? null;
        }

        const result = await this.getFromLinkUncached(name, log);
        if (this.readScopeDepth > 0) {
            this.linkResolutionSnapshot.set(name, result ?? null);
        }
        return result;
    }

    private async getFromLinkUncached(name: string, log=true) {
        if (!name) { return null; }

        // Search with the path
        let path = this.readLinkFile(name, true);
        let directfile = (await this.listFiles()).find((f : IFile) => {
            return f.path.trim() === path.trim()
        });
        if (directfile) {
            if (directfile.path in this.files) {
                return this.files[directfile.path];
            }
            return await this.createClasse(directfile, false);
        }


        let fileName = path.split("/").pop() || "";
        const files = (await this.listFiles()).filter((f : IFile) => f.name === fileName);
        if (files.length > 0) {
            let file = files[0];
            if (files.length > 1) {
                let originalPath = this.readLinkFile(name, true);
                if (originalPath) {
                    // Try to find the best match by scoring path similarity
                    let bestScore = -1;
                    let bestMatch = files[0];
                    
                    const originalSegments = originalPath.split("/");
                    
                    for (const candidateFile of files) {
                        const candidateSegments = candidateFile.path.split("/");
                        let score = 0;
                        
                        // Score based on matching path segments (order independent)
                        for (const originalSegment of originalSegments) {
                            if (candidateSegments.includes(originalSegment)) {
                                score += 1;
                            }
                        }
                        
                        // Bonus for matching the end of the path structure
                        if (candidateFile.path.endsWith("/" + originalPath) || candidateFile.path === originalPath) {
                            score += 10; // Strong preference for exact path match
                        } else {
                            // Check for partial suffix matches
                            for (let i = 1; i <= originalSegments.length; i++) {
                                const suffix = originalSegments.slice(-i).join("/");
                                if (candidateFile.path.endsWith("/" + suffix) || candidateFile.path === suffix) {
                                    score += i; // Score increases with longer suffix matches
                                    break;
                                }
                            }
                        }
                        
                        if (score > bestScore) {
                            bestScore = score;
                            bestMatch = candidateFile;
                        }
                    }
                    
                    file = bestMatch;
                }
                else {
                    console.error("Plusieurs fichiers trouvés pour le lien sans chemin : " + name, files);
                }
            }

            if (file.path in this.files) {
                return this.files[file.path];
            }
            // Résolution d'un lien existant : pas une création, pas de processes onCreate
            return await this.createClasse(file, false);
        }
        if (log) {
            console.error("Fichier non trouvé : " + name);
        }
        return null;
    }

    async getMediaFromLink(link: string) {
        let path = this.readLinkFile(link, true);
        const file = (await this.app.listFiles()).find((f : IFile) => {
            return f.path === path});
        if (file) {
            return file;
        }

        // try with the file name
        let fileName = this.readLinkFile(link);
        const files = (await this.app.listFiles()).filter((f : IFile) => f.name === fileName);
        if (files.length > 0) {
            let file = files[0];
            if (files.length > 1) {
                console.error("Plusieurs fichiers trouvés pour le lien sans chemin : " + link, files);
            }
            return file;
        }

        console.error("Media non trouvé : " + link);
        return null;
    }

    /*
    getFromFolder(folder: Folder) {
        let name = folder.path.split("/")[folder.path.split("/").length - 1];
        for (let file of folder.children || []) {
            if (this.app.isTFile(file) && file.name.includes(name)) {
                return this.getFromFile(file);
            }
        }
        console.error("Le dossier n'a pas de fichier classe : " + folder.path);
    }*/

    async getFromFile(file: IFile): Promise<Classe | undefined> {
        if (this.app.isFolder(file)) {
            let filePath = file.path + "/" + file.name;
            let iFile = await this.app.getFile(filePath)
            if (!iFile) {
                console.error("Le dossier n'a pas de fichier classe : " + file.path);
                return undefined;
            }
        }
        // onCreate = false : charger un fichier existant (ouverture d'une
        // fiche, recherche, enfants) n'est pas une création. Les processes
        // onCreate ne doivent tourner que pour un fichier réellement créé,
        // ce que fait Vault.createFile en appelant explicitement onCreate().
        return await this.createClasse(file, false);
    }

    async createFile(classeType: null | typeof Classe = null, name: string = "", args: {parent? : Classe, properties?: { [key: string]: any }, context?: Classe} = {}): Promise<File | undefined> {
        // Create the new file from the className template
        if (!classeType) {
            const dynamicClasses = Object.keys(Vault.classes);
            classeType = await this.app.selectClasse(this, dynamicClasses, "Quelle classe pour ce fichier ?");
            if (!classeType) { return; }
        }

        // Get populate manager singleton and handle population
        let populatedValues: { [key: string]: any } = {};

        try {
            const populateManager = this.getPopulateManager();

            // Try to populate properties (will check if populate is configured)
            // Pass existing properties from args so they won't be prompted.
            // The context (current note) pre-fills the entries marked
            // `context: current` in the class config.
            const values = await populateManager.populateProperties(
                classeType.name,
                args.properties,
                args.context
            );
            
            if (values === null) {
                // User cancelled - send notice and abort file creation
                this.app.sendNotice('Création annulée : champ requis non rempli');
                return undefined;
            }
            
            // Merge populated values with default values
            populatedValues = await populateManager.mergeWithDefaults(classeType.name, values);
        } catch (error) {
            console.warn(`Could not populate properties for ${classeType.name}:`, error);
        }
        
        // Merge properties from args (from ProcessManager) with populated values
        // Properties from args take priority over populated values
        if (args.properties) {
            populatedValues = { ...populatedValues, ...args.properties };
        }

        // Normalize \r and control characters: Obsidian's YAML serializer
        // (processFrontMatter) doesn't escape \r, so a CR kept in a stored
        // value would produce invalid YAML (quote split across two lines,
        // unreadable frontmatter) on the next frontmatter rewrite.
        populatedValues = sanitizeFrontmatterValue(populatedValues);
        
        if (!name) {
            let classe = await this.app.selectFile(this, [classeType.name], {hint:"Entrer un nom pour ce fichier", classeArgs: args});
            // Select File call createFile if the file doesn't exist
            // No need to continue
            return classe?.file;
        }
        
        // Determine the folder path for the new file
        let folderPath = "";
        
        // Check if there's a parent provided
        if (args.parent) {
            // If parent exists, the file will be moved to the proper folder by onCreate/updateParentFolder
            // So we don't set a folder path here
            folderPath = "";
        } else {
            // No parent - check if the class has a folder configuration
            try {
                const factory = this.getDynamicClassFactory();
                if (factory) {
                    const classConfig = await factory.getClassConfig(classeType.name);
                    if (classConfig?.folder) {
                        folderPath = classConfig.folder;
                        
                        // Ensure the folder exists
                        const folder = await this.app.getFile(folderPath);
                        if (!folder) {
                            await this.app.createFolder(folderPath);
                        }
                    }
                }
            } catch (error) {
                console.warn(`Could not load folder config for ${classeType.name}:`, error);
            }
        }
        
        let templatePath = this.settings.templateFolder + "/" + classeType.name + ".md";
        const templateFile = await this.app.getFile(templatePath);
        
        // Build the file path with folder if specified
        const fileName = name.includes(".md") ? name : `${name}.md`;
        const newFilePath = folderPath ? `${folderPath}/${fileName}` : fileName;
        
        const classePropertyName = this.app.getSettings().classePropertyName || "Classe";
        let templateContent = `---\n${classePropertyName}: ` + classeType.name + "\n---\n";

        if (templateFile && 'extension' in templateFile && (await this.app.isFile(templateFile as IFile))) {
            templateContent = await this.app.readFile(templateFile as IFile);
        } else {
            console.warn("Le fichier template n'existe pas :" + templatePath + ". Un fichier vide sera créé.");
        }
        
        // Apply populated values to template content before creating file
        if (Object.keys(populatedValues).length > 0) {
            
            // Parse frontmatter and inject values
            const frontmatterMatch = templateContent.match(/^---\n([\s\S]*?)\n---/);
            if (frontmatterMatch) {
                // Parse existing frontmatter as YAML
                let frontmatterObj: any;
                try {
                    frontmatterObj = yaml.load(frontmatterMatch[1]) || {};
                } catch (error) {
                    console.error("Error parsing frontmatter YAML:", error);
                    frontmatterObj = {};
                }
                
                // Merge populated values into frontmatter object
                for (const [propName, value] of Object.entries(populatedValues)) {
                    frontmatterObj[propName] = value;
                }
                
                // Serialize back to YAML
                const newFrontmatter = yaml.dump(frontmatterObj, {
                    flowLevel: -1,     // Force le format multi-ligne pour les tableaux
                    lineWidth: -1,     // Pas de limite de largeur de ligne (empêche le folding)
                    noRefs: true,      // Pas de références YAML
                    sortKeys: false,   // Garder l'ordre des clés
                    forceQuotes: true, // Forcer les guillemets pour éviter les problèmes avec les crochets
                    quotingType: '"',  // Utiliser des guillemets doubles
                    noCompatMode: true // Mode moderne (pas de wrap automatique)
                });
                
                // Reconstruct template with updated frontmatter
                templateContent = `---\n${newFrontmatter}---` + templateContent.substring(frontmatterMatch[0].length);
            }
        }
        
        let file: File | null = null;
        try {
            file = new File(this, await this.app.createFile(newFilePath, templateContent));
        } catch (error) {
            // Modifier le fichier s'il existe déjà
            const existingFile = await this.app.getFile(newFilePath);
            if (!existingFile) {
                throw Error("Le fichier n'a pas pu être créé ou modifié : " + newFilePath);
            }
            if (existingFile && 'extension' in existingFile && this.app.isFile(existingFile as IFile)) {
                await this.app.writeFile(existingFile as IFile, templateContent);
                // Récupérer le fichier après modification
                file = new File(this, existingFile as IFile);
            } else {
                throw Error("Le fichier n'a pas pu être créé ou modifié : " + newFilePath);
            }
        }

        if (!file) {
            throw Error("Le fichier n'existe pas : " + newFilePath);
        }
        
        await this.app.waitForFileMetaDataUpdate(file.path, this.app.getSettings().classePropertyName || "Classe", async () => {
            await new Promise(resolve => setTimeout(resolve, 200));
            if (!file) { return; }
            let classe = await this.getFromFile(file);
            if (!classe) {
                console.error("Classe non trouvée pour le fichier : " + file.path);
                return;
            }
            
            // Note: populated values have already been injected into the template
            // before file creation, so we don't need to update them here
            
            await classe.onCreate();

            // onCreate processes (RenameFileAction with normalize, updateParentFolder)
            // may have renamed/moved the file. The classe holds the up-to-date
            // reference (the rename action reloads and setFile()s the new file);
            // the local `file` still points at the pre-creation path. Returning
            // the stale reference makes callers (file suggester, open after
            // create) target a path that no longer exists.
            const refreshedFile = classe.getFile();
            if (refreshedFile) {
                file = refreshedFile;
            }
        });
        return file;
    }

    async refreshAll() {
        // Move all files 
        let watchedFiles: string[] = [];
        for (let file of await this.app.listFiles()) {
            if (watchedFiles.includes(file.name) && !file.name.endsWith(".md")) {
                continue;
            }
            // Un fichier en erreur (frontmatter corrompu, lien cassé...)
            // ne doit pas avorter TOUT le refresh : les fichiers suivants
            // et le nettoyage des dossiers vides ci-dessous ne s'exécutaient
            // jamais dès qu'un seul fichier jetait une exception.
            try {
                const classe = await this.getFromFile(file);
                if (classe) {
                    await classe.onCreate();
                    await classe.onUpdate();
                }
            } catch (error) {
                console.error(`Error refreshing file ${file.path}:`, error);
            }

            // Remove the duplicates
            /*
            for (let file2 of this.app.vault.getFiles()) {
                // Compare the name
                if (file.name === file2.name && file.path != file2.path && this.getFromFile(file)?.getClasse() === this.getFromFile(file2)?.getClasse()) {
                    console.error("Doublon de \n" + file.path + "\n" + file2.path);
                    // Keep the first by default
                    await this.app.vault.delete(file2);
                }
            }*/
            watchedFiles.push(file.name);
        }

        await this.removeEmptyFolders();

        this.app.sendNotice("Vault refresh");
    }

    /**
     * Supprime les dossiers vides du vault.
     * Les dossiers sont traités du plus profond au plus superficiel : un
     * dossier ne devient vide qu'après la suppression de ses sous-dossiers
     * vides — en une seule passe ordonnée, toute la chaîne est nettoyée
     * (l'ancienne passe unique dans l'ordre parent-avant-enfant laissait
     * les parents d'une chaîne vide derrière eux). Les enfants sont
     * ré-vérifiés AVANT chaque suppression : le snapshot renvoyé par
     * listFolders est périmé dès qu'un dossier de la liste est supprimé.
     */
    async removeEmptyFolders(): Promise<void> {
        const folders = await this.app.listFolders();
        folders.sort((a: IFolder, b: IFolder) => b.path.split('/').length - a.path.split('/').length);

        for (const folder of folders) {
            // Jamais la racine du vault
            if (!folder.path || folder.path === '/') {
                continue;
            }
            try {
                const current = await this.app.getFile(folder.path);
                if (current && 'children' in current && (!current.children || current.children.length === 0)) {
                    await this.app.delete(current);
                }
            } catch (error) {
                console.error(`Error deleting folder ${folder.path}:`, error);
            }
        }
    }

    /**
     * Update file metadata from data loaded from JSON.
     * This reads the file's metadata, loads matching data from JSON,
     * and merges them, preserving existing values.
     * @param file The file to update
     * @param className The class name to use for data loading and property filtering
     */
    async updateFileFromData(file: IFile, className: string): Promise<void> {
        // Read existing metadata to get the instance name
        const existingMetadata = await this.app.getMetadata(file);
        const instanceName = existingMetadata?.nom || (file as any).basename;
        
        // Load class data and find matching entry
        const factory = this.getDynamicClassFactory();
        if (!factory) {
            return;
        }
        
        const configManager = factory.getConfigManager();
        try {
            const classData = await configManager.loadClassData(className);
            const matchingData = classData.find((d: any) => d.nom === instanceName || d.name === instanceName);
            
            if (!matchingData) {
                return;
            }
            
            // Merge with existing metadata
            const mergedMetadata = await this.populateManager.mergeDataWithMetadata(
                className,
                matchingData,
                existingMetadata
            );
            
            // Update file metadata
            await this.app.updateMetadata(file, mergedMetadata);
        } catch (error) {
            // No data file configured for this class, that's ok
        }
    }

    async createClasse(file: IFile, onCreate = true): Promise<Classe | undefined> {
        let fileInstance: File;
        let classe: Classe | undefined = undefined;
        if (!(file instanceof File)){
            fileInstance = new File(this, file);
        } else {
            fileInstance = file;
        }
        let existingClass = this.files[file.path];
        if (existingClass) { return existingClass; }
        
        // Use getClassePropertyValue to handle aliases and migration
        const className = await fileInstance.getClassePropertyValue();
        if (!className) {
            console.error("Pas de classe définie dans les métadonnées pour:", fileInstance.getPath());
            const metadata = await this.app.getMetadata(fileInstance);
            console.error("Métadonnées disponibles:", Object.keys(metadata));
            return undefined;
        }

        try {
            // Use the dynamic class factory to get the constructor
            if (Vault.dynamicClassFactory) {
                const constructor = await Vault.dynamicClassFactory.getClass(className);
                if (constructor) {
                    classe =  new constructor(this, fileInstance);
                }
            }
            
            // Fallback to static classes if dynamic factory is not available
            let constructor = Vault.classes[className];
            if (constructor) {
                classe = new constructor(this, fileInstance);
            }
            if (!classe) {
                console.error("Type non connue : " + className);
            }
        } catch (error) {
            console.error("Erreur lors de la création de la classe : " + className, error);
        }
        this.files[fileInstance.path] = classe!;
        if (onCreate){
            await classe?.onCreate();
        }
        return classe;
    }
}