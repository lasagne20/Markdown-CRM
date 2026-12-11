import { Classe } from '../vault/Classe';
import { Property } from '../properties/Property';

/**
 * Condition types for type-safe condition evaluation
 */
export type ConditionType = 
    | 'equals' 
    | 'notEquals' 
    | 'equalsAny' 
    | 'notEqualsAny' 
    | 'contains' 
    | 'notContains' 
    | 'greaterThan' 
    | 'lessThan' 
    | 'greaterThanOrEqual' 
    | 'lessThanOrEqual' 
    | 'isEmpty' 
    | 'isNotEmpty';

/**
 * Base condition interface
 */
interface BaseCondition {
    property: string;
    type: ConditionType;
    not?: boolean;  // NOT operator for individual conditions
}

/**
 * Specific condition interfaces for each type
 */
export interface EqualsCondition extends BaseCondition {
    type: 'equals';
    value: any;
}

export interface NotEqualsCondition extends BaseCondition {
    type: 'notEquals';
    value: any;
}

export interface EqualsAnyCondition extends BaseCondition {
    type: 'equalsAny';
    values: any[];
}

export interface NotEqualsAnyCondition extends BaseCondition {
    type: 'notEqualsAny';
    values: any[];
}

export interface ContainsCondition extends BaseCondition {
    type: 'contains';
    value: string;
}

export interface NotContainsCondition extends BaseCondition {
    type: 'notContains';
    value: string;
}

export interface GreaterThanCondition extends BaseCondition {
    type: 'greaterThan';
    value: number;
}

export interface LessThanCondition extends BaseCondition {
    type: 'lessThan';
    value: number;
}

export interface GreaterThanOrEqualCondition extends BaseCondition {
    type: 'greaterThanOrEqual';
    value: number;
}

export interface LessThanOrEqualCondition extends BaseCondition {
    type: 'lessThanOrEqual';
    value: number;
}

export interface IsEmptyCondition extends BaseCondition {
    type: 'isEmpty';
}

export interface IsNotEmptyCondition extends BaseCondition {
    type: 'isNotEmpty';
}

/**
 * Condition group for hierarchical condition evaluation with logical operators
 */
export interface ConditionGroup {
    operator?: 'AND' | 'OR';     // Default: AND
    not?: boolean;               // NOT operator applied to entire group
    conditions?: Condition[];     // Simple conditions in this group
    groups?: ConditionGroup[];   // Nested condition groups
}

/**
 * Root condition configuration supporting both legacy and new hierarchical format
 */
export interface ConditionConfig {
    operator?: 'AND' | 'OR';     // Root operator (default: AND)
    not?: boolean;               // NOT operator applied to entire config
    conditions?: Condition[];     // Legacy format support
    groups?: ConditionGroup[];   // New hierarchical format
}

/**
 * Direct link condition - Check if the instance has a direct link with the current document
 * This checks if any property of the instance links to the current document
 */
export interface DirectLinkCondition {
    conditionType: 'directLink';
    currentDocument?: Classe; // The current document to compare with (injected at runtime)
    linkProperty?: string; // Optional: specific property to check (if not provided, checks all FileProperty/MultiFileProperty)
}

/**
 * Undirect link condition - Check if other files reference this instance, then filter those referencing files
 * This is useful to filter instances based on their "children" or referencing documents
 * Example: Find communes that have actions with a specific partnership
 */
export interface UndirectLinkCondition {
    conditionType: 'undirectLink';
    referencingFiles?: Classe[]; // Pool of files to search through (can be injected at runtime, or auto-discovered)
    searchAllFiles?: boolean; // If true, automatically search through all available files (requires vault access)
    filterCondition?: PropertyCondition; // Condition to apply on the referencing files
    linkProperty?: string; // Optional: specific property to check in referencing files
}

/**
 * Related class condition - Filter instances based on related class instances that match conditions
 * Example: Find persons who appear in actions in a specific location
 * 
 * - `linkDirection: 'incoming'` checks if the related class has properties pointing to this instance
 *   Example: Person filtered by Actions that reference them (Action.participants → Person)
 * 
 * - `linkDirection: 'outgoing'` checks if this instance has properties pointing to the related class
 *   Example: Person filtered by their own Actions (Person.projects → Action)
 * 
 * - `matchMode: 'any'` (default) returns true if at least one related instance matches
 * - `matchMode: 'all'` returns true only if all related instances match
 */
export interface RelatedClassCondition {
    conditionType: 'relatedClass';
    relatedClass: string; // Name of the related class to check (e.g., 'Action')
    linkDirection: 'incoming' | 'outgoing'; // Direction of the relationship
    linkProperty?: string; // Optional: specific property to check (if omitted, checks all file/multifile properties)
    matchMode?: 'any' | 'all'; // Default: 'any'
    conditions: PropertyCondition[]; // Conditions to apply on related instances
}

/**
 * Property condition - Standard condition on instance property (default)
 */
export type PropertyCondition = 
    | EqualsCondition 
    | NotEqualsCondition 
    | EqualsAnyCondition 
    | NotEqualsAnyCondition 
    | ContainsCondition 
    | NotContainsCondition 
    | GreaterThanCondition 
    | LessThanCondition 
    | GreaterThanOrEqualCondition 
    | LessThanOrEqualCondition 
    | IsEmptyCondition 
    | IsNotEmptyCondition;

/**
 * Current link condition - Check if the INSTANCE is listed in a property
 * (possibly nested, ex: "clients.contacts") of the CURRENT document.
 * Miroir du directLink (qui vérifie que l'instance pointe vers le
 * courant) : utile pour lister les fiches référencées PAR la fiche
 * courante (ex: les contacts des clients/financeurs d'une action).
 */
export interface CurrentLinkCondition {
    conditionType: 'currentLink';
    /** Chemin dans la fiche courante listant des liens (ex: "clients.contacts") */
    linkProperty?: string;
    not?: boolean;
}

/**
 * Union type for all possible conditions
 */
export type Condition =
    | PropertyCondition
    | DirectLinkCondition
    | CurrentLinkCondition
    | UndirectLinkCondition
    | RelatedClassCondition;

/**
 * ConditionManager handles evaluation of conditions against classe instances
 */
export class ConditionManager {
    private vault?: any; // Optional vault reference for auto-discovery

    constructor(vault?: any) {
        this.vault = vault;
    }
    /**
     * Evaluate a single condition against an instance
     * @param currentDocument The current document context (used for DirectLinkCondition and 'current' value)
     * @param entryContext The ObjectProperty entry being edited (enables
     *        "$entry.<propriete>" values — ex: le picker contacts d'une
     *        entrée clients filtré par le client de cette même entrée)
     */
    async evaluateCondition(condition: Condition, instance: Classe, currentDocument?: Classe, entryContext?: any): Promise<boolean> {
        // Check if this is a CurrentLinkCondition (miroir du directLink :
        // l'instance est listée DANS une propriété de la fiche courante)
        if ('conditionType' in condition && condition.conditionType === 'currentLink') {
            const result = await this.evaluateCurrentLinkCondition(condition as CurrentLinkCondition, instance, currentDocument);
            return (condition as any).not ? !result : result;
        }

        // Check if this is a DirectLinkCondition
        if ('conditionType' in condition && condition.conditionType === 'directLink') {
            const result = await this.evaluateDirectLinkCondition(condition, instance, currentDocument);
            return (condition as any).not ? !result : result;
        }

        // Check if this is an UndirectLinkCondition
        if ('conditionType' in condition && condition.conditionType === 'undirectLink') {
            const result = await this.evaluateUndirectLinkCondition(condition, instance, currentDocument);
            return (condition as any).not ? !result : result;
        }

        // Check if this is a RelatedClassCondition
        if ('conditionType' in condition && condition.conditionType === 'relatedClass') {
            const result = await this.evaluateRelatedClassCondition(condition, instance, currentDocument);
            return (condition as any).not ? !result : result;
        }

        // Otherwise, it's a PropertyCondition
        const propertyCondition = condition as PropertyCondition;
        const propertyValue = await this.getPropertyValue(instance, propertyCondition.property);
        const resolveValue = this.createResolveFunction(currentDocument, entryContext);

        let result: boolean;

        switch (propertyCondition.type) {
            case 'equals':
                result = this.isCurrentValue(propertyCondition.value) && currentDocument
                    ? this.handleCurrentComparison(propertyValue, currentDocument)
                    : this.compareValues(propertyValue, resolveValue(propertyCondition.value));
                break;

            case 'notEquals':
                result = this.isCurrentValue(propertyCondition.value) && currentDocument
                    ? !this.handleCurrentComparison(propertyValue, currentDocument)
                    : !this.compareValues(propertyValue, resolveValue(propertyCondition.value));
                break;

            case 'equalsAny':
                if (!Array.isArray(propertyCondition.values) || propertyCondition.values.length === 0) {
                    console.warn(`equalsAny condition requires non-empty 'values' array`);
                    result = false;
                    break;
                }
                result = propertyCondition.values.some(value =>
                    this.isCurrentValue(value) && currentDocument
                        ? this.handleCurrentComparison(propertyValue, currentDocument)
                        : this.compareValues(propertyValue, resolveValue(value))
                );
                break;

            case 'notEqualsAny':
                if (!Array.isArray(propertyCondition.values) || propertyCondition.values.length === 0) {
                    console.warn(`notEqualsAny condition requires non-empty 'values' array`);
                    result = true; // If no values to exclude, everything is allowed
                    break;
                }
                result = !propertyCondition.values.some(value =>
                    this.isCurrentValue(value) && currentDocument
                        ? this.handleCurrentComparison(propertyValue, currentDocument)
                        : this.compareValues(propertyValue, resolveValue(value))
                );
                break;

            case 'contains':
                result = this.handleContainsLogic(propertyValue, propertyCondition.value, currentDocument, false, entryContext);
                break;

            case 'notContains':
                result = this.handleContainsLogic(propertyValue, propertyCondition.value, currentDocument, true, entryContext);
                break;

            case 'greaterThan':
                const gtValueProperty = this.toNumericValueSmart(instance, propertyCondition.property, propertyValue);
                const gtValueCondition = this.toNumericValueSmart(instance, propertyCondition.property, propertyCondition.value);
                result = gtValueProperty !== null && gtValueCondition !== null && gtValueProperty > gtValueCondition;
                break;

            case 'lessThan':
                const ltValueProperty = this.toNumericValueSmart(instance, propertyCondition.property, propertyValue);
                const ltValueCondition = this.toNumericValueSmart(instance, propertyCondition.property, propertyCondition.value);
                result = ltValueProperty !== null && ltValueCondition !== null && ltValueProperty < ltValueCondition;
                break;

            case 'greaterThanOrEqual':
                const gteValueProperty = this.toNumericValueSmart(instance, propertyCondition.property, propertyValue);
                const gteValueCondition = this.toNumericValueSmart(instance, propertyCondition.property, propertyCondition.value);
                result = gteValueProperty !== null && gteValueCondition !== null && gteValueProperty >= gteValueCondition;
                break;

            case 'lessThanOrEqual':
                const lteValueProperty = this.toNumericValueSmart(instance, propertyCondition.property, propertyValue);
                const lteValueCondition = this.toNumericValueSmart(instance, propertyCondition.property, propertyCondition.value);
                result = lteValueProperty !== null && lteValueCondition !== null && lteValueProperty <= lteValueCondition;
                break;

            case 'isEmpty':
                result = propertyValue === null || propertyValue === undefined || propertyValue === '' || 
                       (Array.isArray(propertyValue) && propertyValue.length === 0);
                break;

            case 'isNotEmpty':
                result = propertyValue !== null && propertyValue !== undefined && propertyValue !== '' &&
                       (!Array.isArray(propertyValue) || propertyValue.length > 0);
                break;

            default:
                console.warn(`Unknown condition type: ${(propertyCondition as any).type}`);
                result = false;
                break;
        }

        // Apply NOT if specified on the condition
        // Apply NOT if specified on the condition
        return propertyCondition.not ? !result : result;
    }

    /**
     * Check if a value is 'current' or '$current'
     */
    private isCurrentValue(value: any): boolean {
        return value === 'current' || value === '$current';
    }

    /**
     * Handle comparison when value is 'current' or '$current'
     */
    private handleCurrentComparison(propertyValue: any, currentDocument: Classe): boolean {
        const currentFileName = currentDocument.getName();
        const currentFilePath = currentDocument.getPath() || '';
        return this.hasLinkToDocument(propertyValue, currentFileName, currentFilePath);
    }

    /**
     * Create a resolve function for transforming values.
     * Values "$entry.<propriete>" are read on the ObjectProperty entry
     * being edited (entryContext) ; "current"/"$current" on the current
     * document.
     */
    private createResolveFunction(currentDocument?: Classe, entryContext?: any): (value: any) => any {
        return (value: any): any => {
            if (typeof value === 'string' && value.startsWith('$entry.')) {
                if (!entryContext || typeof entryContext !== 'object') {
                    console.warn(`Condition uses "${value}" but no ObjectProperty entry context was provided`);
                    return null;
                }
                const entryPath = value.slice('$entry.'.length);
                let entryValue: any = entryContext;
                for (const key of entryPath.split('.')) {
                    entryValue = entryValue?.[key];
                }
                return entryValue ?? null;
            }
            if (this.isCurrentValue(value)) {
                if (!currentDocument) {
                    console.warn(`Condition uses "${value}" but no currentDocument was provided`);
                    return value; // Return as-is, will fail the condition
                }
                // Use the file name, not the class name
                const file = currentDocument.getFile();
                if (file && file.getName) {
                    const fileName = file.getName(false); // false = without .md extension
                    return `[[${fileName}]]`;
                } else if (currentDocument.getPath) {
                    const path = currentDocument.getPath();
                    if (path) {
                        // Extract filename from path without extension
                        const fileName = path.split('/').pop()?.replace(/\.md$/, '') || path;
                        return `[[${fileName}]]`;
                    }
                }
                // Fallback to class name if file info not available
                return `[[${currentDocument.getName()}]]`;
            }
            return value;
        };
    }

    /**
     * Handle contains/notContains logic with proper current value support
     */
    /**
     * Normalisation pour le "contains" : minuscules + suppression des
     * diacritiques (accents). "Collège".normalizeForContains() === "college",
     * ce qui rend la recherche insensible à la casse et aux accents des deux
     * côtés. Les liaisons "current" (liens vers le fichier courant) ne sont
     * PAS normalisées : elles matchent un fichier précis, pas un mot-clé.
     */
    private normalizeForContains(value: string): string {
        return value
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
    }

    /**
     * Variantes de comparaison d'une valeur pouvant être un lien
     * "[[chemin/complet/Fiche.md|Alias]]" : valeur brute, chemin, alias,
     * basename avec et sans extension — normalisées (minuscules, sans
     * diacritiques). Permet au "contains" de matcher un lien court
     * "[[Lycée de Vizille]]" contre un lien chemin complet (ou
     * l'inverse), quel que soit le format stocké dans le frontmatter.
     */
    private linkVariants(value: any): string[] {
        const raw = String(value ?? '').trim();
        const variants = new Set<string>();
        const normalized = this.normalizeForContains(raw);
        if (normalized) { variants.add(normalized); }
        const linkMatch = raw.match(/^\[\[([^|\]]+)(?:\|([^\]]*))?\]\]$/);
        if (linkMatch) {
            const path = linkMatch[1].trim();
            const alias = linkMatch[2]?.trim();
            for (const candidate of [path, alias]) {
                if (!candidate) { continue; }
                const base = candidate.split('/').pop() ?? candidate;
                for (const variant of [candidate, base, base.replace(/\.md$/, '')]) {
                    const normalizedVariant = this.normalizeForContains(variant);
                    if (normalizedVariant) { variants.add(normalizedVariant); }
                }
            }
        }
        return [...variants];
    }

    /**
     * Comparaison contains entre une valeur de propriété (string ou
     * tableau de strings) et une valeur de condition : comportement
     * historique (inclusion brute normalisée) puis, si échec, variantes
     * de liens (chemin complet ~ lien court ~ alias).
     */
    private containsMatches(propertyValue: string | string[], resolvedValue: any): boolean {
        const conditionVariants = this.linkVariants(resolvedValue);
        // Inclusion brute (comportement historique) : String(null) = "null"
        // ne matche pas ; une valeur vide "" matche tout, comme avant.
        const haystack = Array.isArray(propertyValue)
            ? JSON.stringify(propertyValue)
            : propertyValue;
        const needle = this.normalizeForContains(String(resolvedValue));
        if (this.normalizeForContains(haystack).includes(needle)) {
            return true;
        }
        // Variantes de liens : chaque élément est comparé au basename /
        // alias du lien de la condition (et réciproquement)
        const elements = Array.isArray(propertyValue) ? propertyValue : [propertyValue];
        return elements.some(element =>
            typeof element === 'string' &&
            this.linkVariants(element).some(elementVariant =>
                conditionVariants.some(conditionVariant =>
                    elementVariant === conditionVariant || elementVariant.includes(conditionVariant)
                )
            )
        );
    }

    private handleContainsLogic(propertyValue: any, conditionValue: any, currentDocument?: Classe, negate: boolean = false, entryContext?: any): boolean {
        const resolveValue = this.createResolveFunction(currentDocument, entryContext);
        const resolvedValue = resolveValue(conditionValue);

        if (typeof propertyValue === 'string') {
            if (this.isCurrentValue(conditionValue) && currentDocument) {
                const result = this.handleCurrentComparison(propertyValue, currentDocument);
                return negate ? !result : result;
            }
            const result = this.containsMatches(propertyValue, resolvedValue);
            return negate ? !result : result;
        }

        if (Array.isArray(propertyValue)) {
            if (this.isCurrentValue(conditionValue) && currentDocument) {
                // For arrays, check each element individually if they're strings with links
                if (propertyValue.every(item => typeof item === 'string')) {
                    const result = this.handleCurrentComparison(propertyValue, currentDocument);
                    return negate ? !result : result;
                } else {
                    // For complex objects, use JSON.stringify and hasLinkToDocument on the JSON string
                    const jsonStr = JSON.stringify(propertyValue);
                    const result = this.handleCurrentComparison(jsonStr, currentDocument);
                    return negate ? !result : result;
                }
            }
            const result = this.containsMatches(propertyValue as string[], resolvedValue);
            return negate ? !result : result;
        }

        // For objects or other complex types
        if (propertyValue && typeof propertyValue === 'object') {
            if (this.isCurrentValue(conditionValue) && currentDocument) {
                const jsonStr = JSON.stringify(propertyValue);
                const result = this.handleCurrentComparison(jsonStr, currentDocument);
                return negate ? !result : result;
            }
            const jsonStr = this.normalizeForContains(JSON.stringify(propertyValue));
            const result = jsonStr.includes(this.normalizeForContains(String(resolvedValue)));
            return negate ? !result : result;
        }

        return negate ? true : false;
    }

    /**
     * Evaluate a DirectLinkCondition
     * Checks if the instance has a direct link to the current document
     * @param currentDocument The current document to check links against
     */
    /**
     * Evaluate a CurrentLinkCondition : l'instance est-elle listée dans
     * la propriété linkProperty de la fiche COURANTE ? Miroir du
     * directLink (qui teste si l'instance pointe vers le courant).
     * Les chemins pointés sur des ObjectProperty renvoient des tableaux
     * imbriqués (une valeur par entrée, ex: une liste de contacts par
     * entrée clients) : aplatissement en liste plate de liens.
     */
    private async evaluateCurrentLinkCondition(condition: CurrentLinkCondition, instance: Classe, currentDocument?: Classe): Promise<boolean> {
        if (!currentDocument) {
            console.warn('CurrentLinkCondition requires currentDocument to be provided');
            return false;
        }

        const instanceFileName = instance.getName();
        const instanceFilePath = instance.getPath() || '';

        if (!condition.linkProperty) {
            console.warn('CurrentLinkCondition requires a linkProperty (ex: "clients.contacts")');
            return false;
        }

        const containerValue = await this.getPropertyValue(currentDocument, condition.linkProperty);
        const flatten = (value: any): any[] =>
            Array.isArray(value) ? value.flatMap(flatten) : [value];
        const links = containerValue == null ? [] : flatten(containerValue);

        return this.hasLinkToDocument(links, instanceFileName, instanceFilePath);
    }

    private async evaluateDirectLinkCondition(condition: DirectLinkCondition, instance: Classe, currentDocument?: Classe): Promise<boolean> {
        if (!currentDocument) {
            console.warn('DirectLinkCondition requires currentDocument to be provided');
            return false;
        }
        
        const currentFileName = currentDocument.getName();
        const currentFilePath = currentDocument.getPath() || '';

        // If a specific property is specified, only check that property
        if (condition.linkProperty) {
            const propertyValue = await this.getPropertyValue(instance, condition.linkProperty);
            return this.hasLinkToDocument(propertyValue, currentFileName, currentFilePath);
        }

        // Otherwise, check all FileProperty and MultiFileProperty in the instance
        const properties = instance.getAllProperties();
        for (const [propertyName, property] of Object.entries(properties)) {
            // Check if this is a FileProperty or MultiFileProperty
            if (property.type === 'file' || property.type === 'multiFile') {
                const propertyValue = await property.read(instance);
                if (this.hasLinkToDocument(propertyValue, currentFileName, currentFilePath)) {
                    return true;
                }
            } else if (property.type === 'object') {
                // Check nested properties inside ObjectProperty
                const objectProp = property as any;
                if (objectProp.properties) {
                    for (const [nestedPropName, nestedProperty] of Object.entries(objectProp.properties)) {
                        const nested = nestedProperty as any;
                        if (nested.type === 'file' || nested.type === 'multiFile') {
                            const nestedValue = await nested.read(instance);
                            if (this.hasLinkToDocument(nestedValue, currentFileName, currentFilePath)) {
                                return true;
                            }
                        }
                    }
                }
            }
        }

        return false;
    }

    /**
     * Evaluate an UndirectLinkCondition
     * Checks if other files reference this instance, then filters those referencing files
     * @param condition The undirect link condition
     * @param instance The current instance to find references to
     * @param currentDocument The current document context (for nested conditions)
     */
    private async evaluateUndirectLinkCondition(condition: UndirectLinkCondition, instance: Classe, currentDocument?: Classe): Promise<boolean> {
        const instanceFileName = instance.getName();
        const instanceFilePath = instance.getPath() || '';

        // Determine the pool of files to search through
        let filesToSearch: Classe[] = [];
        
        if (condition.referencingFiles && condition.referencingFiles.length > 0) {
            // Use provided files
            filesToSearch = condition.referencingFiles;
        } else if (condition.searchAllFiles) {
            // Auto-discover files from vault
            filesToSearch = await this.getAllFilesFromVault(instance);
        } else {
            console.warn('UndirectLinkCondition requires either referencingFiles to be provided or searchAllFiles to be true');
            return false;
        }

        // Find all files that reference this instance
        const referencingFiles: Classe[] = [];
        
        for (const file of filesToSearch) {
            let hasReference = false;

            // If a specific property is specified, only check that property
            if (condition.linkProperty) {
                const propertyValue = await this.getPropertyValue(file, condition.linkProperty);
                if (this.hasLinkToDocument(propertyValue, instanceFileName, instanceFilePath)) {
                    hasReference = true;
                }
            } else {
                // Otherwise, check all FileProperty and MultiFileProperty in the file
                const properties = file.getAllProperties();
                for (const [propertyName, property] of Object.entries(properties)) {
                    // Check if this is a FileProperty or MultiFileProperty
                    if (property.type === 'file' || property.type === 'multiFile') {
                        const propertyValue = await property.read(file);
                        if (this.hasLinkToDocument(propertyValue, instanceFileName, instanceFilePath)) {
                            hasReference = true;
                            break;
                        }
                    } else if (property.type === 'object') {
                        // Check nested properties inside ObjectProperty
                        const objectProp = property as any;
                        if (objectProp.properties) {
                            for (const [nestedPropName, nestedProperty] of Object.entries(objectProp.properties)) {
                                const nested = nestedProperty as any;
                                if (nested.type === 'file' || nested.type === 'multiFile') {
                                    const nestedValue = await nested.read(file);
                                    if (this.hasLinkToDocument(nestedValue, instanceFileName, instanceFilePath)) {
                                        hasReference = true;
                                        break;
                                    }
                                }
                            }
                        }
                        if (hasReference) break;
                    }
                }
            }

            if (hasReference) {
                referencingFiles.push(file);
            }
        }

        // If no files reference this instance, return false
        if (referencingFiles.length === 0) {
            return false;
        }

        // If no filter condition is specified, return true (there are referencing files)
        if (!condition.filterCondition) {
            return true;
        }

        // Apply the filter condition to the referencing files
        for (const referencingFile of referencingFiles) {
            const conditionResult = await this.evaluateCondition(condition.filterCondition, referencingFile, currentDocument);
            if (conditionResult) {
                return true; // At least one referencing file matches the filter condition
            }
        }

        return false; // No referencing files match the filter condition
    }

    /**
     * Evaluate a RelatedClassCondition
     * Filters instances based on related class instances that match conditions
     * @param condition The related class condition
     * @param instance The current instance to check
     * @param currentDocument The current document context (for nested conditions)
     */
    private async evaluateRelatedClassCondition(condition: RelatedClassCondition, instance: Classe, currentDocument?: Classe): Promise<boolean> {
        const instanceFileName = instance.getName();
        const instanceFilePath = instance.getPath() || '';
        const matchMode = condition.matchMode || 'any';

        // Find related instances that link to/from this instance
        const linkedInstances: Classe[] = [];

        if (condition.linkDirection === 'incoming') {
            // Incoming: Related class has properties pointing TO this instance
            // Example: Action.participants → Person
            
            // Get all instances of the related class
            if (!this.vault) {
                console.warn('RelatedClassCondition requires vault to be provided to ConditionManager');
                return false;
            }
            const relatedInstances = await this.vault.getClassInstances(condition.relatedClass);
            
            if (!relatedInstances || relatedInstances.length === 0) {
                return false; // No instances of the related class exist
            }

            for (const relatedInstance of relatedInstances) {
                let hasLink = false;

                if (condition.linkProperty) {
                    // Check specific property
                    const property = relatedInstance.getProperty(condition.linkProperty);
                    if (property && (property.type === 'file' || property.type === 'multiFile')) {
                        const propertyValue = await property.read(relatedInstance);
                        if (this.hasLinkToDocument(propertyValue, instanceFileName, instanceFilePath)) {
                            hasLink = true;
                        }
                    }
                } else {
                    // Check all file/multifile properties
                    const properties = relatedInstance.getAllProperties();
                    for (const [propName, property] of Object.entries(properties)) {
                        const prop = property as any;
                        if (prop.type === 'file' || prop.type === 'multiFile') {
                            const propertyValue = await prop.read(relatedInstance);
                            if (this.hasLinkToDocument(propertyValue, instanceFileName, instanceFilePath)) {
                                hasLink = true;
                                break;
                            }
                        } else if (prop.type === 'object') {
                            // Check nested properties inside ObjectProperty.
                            // ATTENTION : la valeur d'une propriété imbriquée
                            // (ex contacts dans clients) vit DANS la valeur
                            // de l'ObjectProperty (clients: [{client: ...,
                            // contacts: [[Alice]]}]) : nested.read(instance)
                            // chercherait une clé top-level "contacts" qui
                            // n'existe pas dans le frontmatter et renverrait
                            // toujours undefined — aucun lien trouvé.
                            const objectItems = await this.readObjectPropertyValue(prop, relatedInstance);
                            for (const item of objectItems) {
                                if (!item || typeof item !== 'object') { continue; }
                                for (const [nestedPropName, nestedProperty] of Object.entries(prop.properties ?? {})) {
                                    const nested = nestedProperty as any;
                                    if (nested.type === 'file' || nested.type === 'multiFile') {
                                        if (this.hasLinkToDocument(item[nestedPropName], instanceFileName, instanceFilePath)) {
                                            hasLink = true;
                                            break;
                                        }
                                    }
                                }
                                if (hasLink) { break; }
                            }
                        }
                    }
                }

                if (hasLink) {
                    linkedInstances.push(relatedInstance);
                }
            }
        } else {
            // Outgoing: This instance has properties pointing TO related class
            // Example: Person.projects → Action

            // Résout chaque lien brut ([[Nom]]) vers une instance de la
            // classe liée et l'ajoute aux instances liées
            const resolveLinks = async (rawValue: any): Promise<void> => {
                const links = Array.isArray(rawValue) ? rawValue : [rawValue];
                for (const link of links) {
                    if (!link) { continue; }
                    const linkedFile = await this.vault.getFromLink(link);
                    if (linkedFile && linkedFile.getClassName() === condition.relatedClass) {
                        linkedInstances.push(linkedFile);
                    }
                }
            };

            if (condition.linkProperty) {
                if (condition.linkProperty.includes('.')) {
                    // Notation "objet.proprieteImbriquee" (ex clients.contacts) :
                    // la valeur vit dans les items de l'ObjectProperty
                    const [objectPropName, nestedPropName] = condition.linkProperty.split('.');
                    const objectProp = instance.getProperty(objectPropName) as any;
                    if (objectProp && objectProp.type === 'object' && objectProp.properties?.[nestedPropName]) {
                        const items = await this.readObjectPropertyValue(objectProp, instance);
                        for (const item of items) {
                            if (item && typeof item === 'object') {
                                await resolveLinks(item[nestedPropName]);
                            }
                        }
                    }
                } else {
                    // Check specific property
                    const property = instance.getProperty(condition.linkProperty);
                    if (property && (property.type === 'file' || property.type === 'multiFile')) {
                        await resolveLinks(await property.read(instance));
                    }
                }
            } else {
                // Check all file/multifile properties
                const allProperties = instance.getAllProperties();
                for (const property of Object.values(allProperties)) {
                    const prop = property as any;
                    if (prop.type === 'file' || prop.type === 'multiFile') {
                        await resolveLinks(await prop.read(instance));
                    } else if (prop.type === 'object' && prop.properties) {
                        // Propriétés imbriquées : leurs valeurs vivent dans
                        // les items de l'ObjectProperty, pas au top-level du
                        // frontmatter — un nested.read(instance) renverrait
                        // toujours undefined.
                        const items = await this.readObjectPropertyValue(prop, instance);
                        for (const item of items) {
                            if (!item || typeof item !== 'object') { continue; }
                            for (const [nestedPropName, nestedProperty] of Object.entries(prop.properties)) {
                                const nested = nestedProperty as any;
                                if (nested.type === 'file' || nested.type === 'multiFile') {
                                    await resolveLinks(item[nestedPropName]);
                                }
                            }
                        }
                    }
                }
            }
        }

        // If no linked instances found
        if (linkedInstances.length === 0) {
            return false;
        }

        // If no conditions specified, return true (at least one instance is linked)
        if (!condition.conditions || condition.conditions.length === 0) {
            return true;
        }

        // Evaluate conditions on linked instances
        const matchingInstances: Classe[] = [];
        
        for (const linkedInstance of linkedInstances) {
            let allConditionsMet = true;

            for (const nestedCondition of condition.conditions) {
                const conditionResult = await this.evaluateCondition(nestedCondition, linkedInstance, currentDocument);
                if (!conditionResult) {
                    allConditionsMet = false;
                    break;
                }
            }

            if (allConditionsMet) {
                matchingInstances.push(linkedInstance);
            }
        }

        // Apply match mode
        if (matchMode === 'all') {
            // All linked instances must match conditions
            return linkedInstances.length > 0 && matchingInstances.length === linkedInstances.length;
        } else {
            // At least one linked instance matches conditions (default)
            return matchingInstances.length > 0;
        }
    }

    /**
     * Lit la valeur d'une ObjectProperty comme liste d'items : tableau
     * depuis les métadonnées, objet unique enveloppé, chaîne JSON acceptée.
     * Retourne [] si vide ou illisible.
     */
    private async readObjectPropertyValue(objectProperty: any, instance: Classe): Promise<any[]> {
        let value: any;
        try {
            value = await objectProperty.read(instance);
        } catch {
            return [];
        }
        if (typeof value === 'string') {
            try {
                value = JSON.parse(value);
            } catch {
                return [];
            }
        }
        if (!Array.isArray(value)) {
            value = (value && typeof value === 'object') ? [value] : [];
        }
        return value;
    }

    /**
     * Check if a property value contains a link to the specified document
     */
    private hasLinkToDocument(propertyValue: any, fileName: string, filePath: string): boolean {
        if (!propertyValue) {
            return false;
        }

        // Extract the base filename from the path (without extension)
        const getFileBaseName = (path: string): string => {
            const parts = path.split('/');
            const fileWithExt = parts[parts.length - 1];
            return fileWithExt.replace(/\.md$/, '');
        };

        // Normalize by removing spaces for comparison
        const normalize = (str: string): string => str.replace(/\s+/g, '');

        const fileBaseName = filePath ? getFileBaseName(filePath) : fileName;
        const normalizedFileName = normalize(fileName);
        const normalizedFileBaseName = normalize(fileBaseName);

        const matchesLink = (linkTarget: string): boolean => {
            const normalizedLinkTarget = normalize(linkTarget);
            
            // Direct match
            if (linkTarget === fileName || linkTarget === filePath || linkTarget.endsWith('/' + fileName)) {
                return true;
            }
            
            // Normalized match (handles spaces: "Partenariat 1" vs "Partenariat1")
            if (normalizedLinkTarget === normalizedFileName || normalizedLinkTarget === normalizedFileBaseName) {
                return true;
            }
            
            // Check if link ends with the filename (with path)
            if (linkTarget.endsWith('/' + fileName)) {
                return true;
            }
            
            return false;
        };

        // Single link (string)
        if (typeof propertyValue === 'string') {
            // Extract the link name from [[LinkName]] or [[path/to/LinkName|DisplayName]]
            const linkMatch = propertyValue.match(/\[\[([^\]|]+)/);
            if (linkMatch) {
                const linkTarget = linkMatch[1];
                return matchesLink(linkTarget);
            }
            return false;
        }

        // Array of links
        if (Array.isArray(propertyValue)) {
            return propertyValue.some(link => {
                if (typeof link === 'string') {
                    const linkMatch = link.match(/\[\[([^\]|]+)/);
                    if (linkMatch) {
                        const linkTarget = linkMatch[1];
                        return matchesLink(linkTarget);
                    }
                }
                return false;
            });
        }

        return false;
    }

    /**
     * Evaluate multiple conditions with AND logic
     * @param currentDocument The current document context (used for DirectLinkCondition)
     */
    async evaluateConditions(conditions: Condition[], instance: Classe, currentDocument?: Classe, entryContext?: any): Promise<boolean> {
        if (!conditions || conditions.length === 0) {
            return true; // No conditions means always true
        }

        // All conditions must be true (AND logic)
        for (const condition of conditions) {
            const result = await this.evaluateCondition(condition, instance, currentDocument, entryContext);
            if (!result) {
                return false;
            }
        }

        return true;
    }

    /**
     * Get property value from instance
     * Supports nested paths like "suivie.action" for ObjectProperty arrays
     */
    private async getPropertyValue(instance: Classe, propertyName: string): Promise<any> {
        try {
            // Indexation de tableau dans les chemins de conditions
            // (ex: "postes[0].institution") : même syntaxe que les colonnes
            // de table — on lit l'élément indexé puis on navigue le reste
            // du chemin sur cet élément
            const indexMatch = propertyName.match(/^(\w+)\[(\d+)\](?:\.(.+))?$/);
            if (indexMatch) {
                const [, baseName, indexStr, nestedPath] = indexMatch;
                const baseProperty = instance.getProperty(baseName);
                if (!baseProperty) {
                    console.warn(`Property ${baseName} not found on instance`);
                    return null;
                }
                const baseValue = await baseProperty.read(instance);
                if (!Array.isArray(baseValue)) {
                    return null;
                }
                const element = baseValue[parseInt(indexStr, 10)];
                if (element === null || element === undefined) {
                    return null;
                }
                if (!nestedPath) {
                    return element;
                }
                if (typeof element !== 'object') {
                    return null;
                }
                return await this.navigateNestedPath(element, nestedPath.split('.'));
            }

            // Check if this is a nested property path (e.g., "suivie.action")
            if (propertyName.includes('.')) {
                const parts = propertyName.split('.');
                const basePropName = parts[0];
                const nestedPath = parts.slice(1).join('.');
                
                const baseProperty = instance.getProperty(basePropName);
                if (!baseProperty) {
                    console.warn(`Property ${basePropName} not found on instance`);
                    return null;
                }

                // Read the base property value
                const baseValue = await baseProperty.read(instance);
                
                if (!baseValue) {
                    return null;
                }

                // If base value is an array (ObjectProperty list), extract nested property from all items
                if (Array.isArray(baseValue)) {
                    const nestedValues: any[] = [];
                    for (const item of baseValue) {
                        if (item && typeof item === 'object') {
                            const value = await this.navigateNestedPath(item, parts.slice(1));
                            if (value !== null && value !== undefined) {
                                nestedValues.push(value);
                            }
                        }
                    }
                    // Return array of nested values
                    return nestedValues.length > 0 ? nestedValues : null;
                }

                // If base value is a single object, navigate to nested property
                if (typeof baseValue === 'object') {
                    return await this.navigateNestedPath(baseValue, parts.slice(1));
                }

                return null;
            }

            // Simple property access (no dots)
            const property = instance.getProperty(propertyName);
            if (!property) {
                console.warn(`Property ${propertyName} not found on instance`);
                return null;
            }

            return await property.read(instance);
        } catch (error) {
            console.error(`Error reading property ${propertyName}:`, error);
            return null;
        }
    }

    /**
     * Walk a nested path inside an object (ObjectProperty entry or plain object).
     * Navigation is done by raw dict keys. When the path tries to read a
     * property of a mid-path STRING, the string is treated as a file link
     * ("[[Name]]" or plain file name): it is resolved to its Classe and the
     * remaining path is evaluated on that file. This is what makes conditions
     * like "postes.institution.type" work — reading the type of the
     * institution a Personne's poste links to.
     * Returns null when navigation fails (broken link, unknown key, no vault).
     */
    private async navigateNestedPath(value: any, parts: string[]): Promise<any> {
        for (let i = 0; i < parts.length; i++) {
            if (value && typeof value === 'object' && parts[i] in value) {
                value = value[parts[i]];
                continue;
            }

            // Mid-path string: a file link to resolve, then delegate the
            // remaining parts to the linked Classe
            if (typeof value === 'string') {
                const getFromLink = (this.vault as any)?.getFromLink;
                if (typeof getFromLink !== 'function') {
                    return null;
                }
                const linked = await getFromLink.call(this.vault, value, false);
                if (!linked || typeof linked.getPropertyValue !== 'function') {
                    return null;
                }
                try {
                    return await linked.getPropertyValue(parts.slice(i).join('.'));
                } catch (error) {
                    console.warn(`Error reading "${parts.slice(i).join('.')}" from linked file "${value}":`, error);
                    return null;
                }
            }

            return null;
        }
        return value;
    }

    /**
     * Compare two values with proper type handling
     */
    private compareValues(value1: any, value2: any): boolean {
        // Handle null/undefined
        if (value1 === null || value1 === undefined) {
            return value2 === null || value2 === undefined;
        }

        // String comparison (case-insensitive)
        if (typeof value1 === 'string' && typeof value2 === 'string') {
            return value1.toLowerCase() === value2.toLowerCase();
        }

        // Number comparison (with type coercion for string numbers)
        const num1 = this.toNumber(value1);
        const num2 = this.toNumber(value2);
        if (num1 !== null && num2 !== null) {
            return num1 === num2;
        }

        // Boolean comparison
        if (typeof value1 === 'boolean' && typeof value2 === 'boolean') {
            return value1 === value2;
        }

        // Array comparison (shallow)
        if (Array.isArray(value1) && Array.isArray(value2)) {
            if (value1.length !== value2.length) return false;
            return value1.every((val, index) => this.compareValues(val, value2[index]));
        }

        // Default: use strict equality
        return value1 === value2;
    }

    /**
     * Convert value to number if possible
     */
    private toNumber(value: any): number | null {
        if (typeof value === 'number') {
            return value;
        }
        if (typeof value === 'string') {
            const num = parseFloat(value);
            return isNaN(num) ? null : num;
        }
        return null;
    }

    /**
     * Smart numeric conversion that uses date conversion for DateProperty, number conversion for others
     * Combines the logic of both toNumber and toDateNumber based on property type
     */
    private toNumericValueSmart(instance: Classe, propertyName: string, value: any): number | null {
        try {
            const property = instance.getProperty(propertyName);
            const isDateProperty = property && (property.type === 'date' || property.type === 'dateRange');
            
            if (isDateProperty) {
                // RangeDateProperty values are stored as "YYYY-MM-DD" or
                // "YYYY-MM-DD to YYYY-MM-DD": compare on the START of the range.
                if (property.type === 'dateRange' && typeof value === 'string' && value.includes(' to ')) {
                    value = value.split(' to ')[0].trim();
                }
                // Date conversion logic
                // Already a number (timestamp)
                if (typeof value === 'number') {
                    return value;
                }

                // Date object
                if (value instanceof Date) {
                    return value.getTime();
                }

                // String conversion for dates
                if (typeof value === 'string') {
                    // Relative date keywords with optional +/- offset:
                    //   today / yesterday / tomorrow      offset in days
                    //   startOfYear / endOfYear           offset in years
                    //   startOfMonth / endOfMonth         offset in months
                    // (midnight UTC, aligned with the parsing of "YYYY-MM-DD" values below)
                    const keywordMatch = /^(today|yesterday|tomorrow|startOfYear|endOfYear|startOfMonth|endOfMonth)(?:([+-])(\d+))?$/.exec(value);
                    if (keywordMatch) {
                        const keyword = keywordMatch[1];
                        const offset = keywordMatch[3]
                            ? parseInt(keywordMatch[3], 10) * (keywordMatch[2] === '-' ? -1 : 1)
                            : 0;
                        const now = new Date();
                        if (keyword === 'today' || keyword === 'yesterday' || keyword === 'tomorrow') {
                            const baseDays = keyword === 'today' ? 0 : (keyword === 'tomorrow' ? 1 : -1);
                            return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + baseDays + offset)).getTime();
                        }
                        if (keyword === 'startOfYear') {
                            return new Date(Date.UTC(now.getUTCFullYear() + offset, 0, 1)).getTime();
                        }
                        if (keyword === 'endOfYear') {
                            return new Date(Date.UTC(now.getUTCFullYear() + offset, 11, 31)).getTime();
                        }
                        if (keyword === 'startOfMonth') {
                            return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).getTime();
                        }
                        // endOfMonth: day 0 of the following month = last day of the target month
                        return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset + 1, 0)).getTime();
                    }

                    // Year only: "2024"
                    if (/^\d{4}$/.test(value)) {
                        const year = parseInt(value, 10);
                        return new Date(year, 0, 1).getTime(); // January 1st of that year
                    }

                    // Date format: "2024-12-31"
                    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(value)) {
                        const date = new Date(value);
                        return isNaN(date.getTime()) ? null : date.getTime();
                    }

                    // ISO date format or other date strings
                    const date = new Date(value);
                    if (!isNaN(date.getTime())) {
                        return date.getTime();
                    }

                    // Fallback: try parsing as number
                    const num = parseFloat(value);
                    return isNaN(num) ? null : num;
                }
                
                return null;
            } else {
                // Regular number conversion logic
                if (typeof value === 'number') {
                    return value;
                }
                if (typeof value === 'string') {
                    const num = parseFloat(value);
                    return isNaN(num) ? null : num;
                }
                return null;
            }
        } catch (error) {
            // Fallback to regular number conversion if property lookup fails
            if (typeof value === 'number') {
                return value;
            }
            if (typeof value === 'string') {
                const num = parseFloat(value);
                return isNaN(num) ? null : num;
            }
            return null;
        }
    }

    /**
     * Create a validation function that can be used to filter files
     * This function evaluates conditions against a Classe instance
     * 
     * @param conditions Array of conditions to evaluate
     * @param currentDocument Optional current document for DirectLinkCondition evaluation and 'current' value resolution
     * @returns An async function that takes a Classe and returns true if it passes all conditions
     */
    createValidationFunction(conditions: Condition[], currentDocument?: Classe, entryContext?: any): (instance: Classe) => Promise<boolean> {
        return async (instance: Classe): Promise<boolean> => {
            return await this.evaluateConditions(conditions, instance, currentDocument, entryContext);
        };
    }

    /**
     * Parse conditions from YAML config format
     * Converts plain objects to typed Condition objects
     */
    static parseConditions(conditionsConfig: any[]): Condition[] {
        return conditionsConfig.map(config => {
            // Check if it's a DirectLinkCondition (special marker in YAML)
            if (config.conditionType === 'directLink') {
                return {
                    conditionType: 'directLink',
                    linkProperty: config.linkProperty,
                    // currentDocument will be injected at runtime
                } as any as DirectLinkCondition;
            }

            // Check if it's an UndirectLinkCondition
            if (config.conditionType === 'undirectLink') {
                return {
                    conditionType: 'undirectLink',
                    linkProperty: config.linkProperty,
                    searchAllFiles: config.searchAllFiles,
                    filterCondition: config.filterCondition,
                    // referencingFiles will be injected at runtime if not using searchAllFiles
                } as any as UndirectLinkCondition;
            }

            // Otherwise, it's a PropertyCondition
            return config as Condition;
        });
    }

    /**
     * Evaluate hierarchical condition configuration
     * @param conditionConfig The condition configuration (supports groups, operators, and backward compatibility)
     * @param instance The Classe instance to test
     * @param currentDocument The current document context
     */
    async evaluateConditionConfig(conditionConfig: ConditionConfig, instance: Classe, currentDocument?: Classe): Promise<boolean> {
        // Handle backward compatibility: if it's just an array of conditions
        if (Array.isArray(conditionConfig)) {
            return await this.evaluateConditions(conditionConfig, instance, currentDocument);
        }

        // Handle single condition
        if (this.isCondition(conditionConfig)) {
            return await this.evaluateCondition(conditionConfig as Condition, instance, currentDocument);
        }

        // Handle condition group
        if (this.isConditionGroup(conditionConfig)) {
            return await this.evaluateConditionGroup(conditionConfig as ConditionGroup, instance, currentDocument);
        }

        // If none of the above, treat as an AND group of conditions
        if (conditionConfig.conditions) {
            const group: ConditionGroup = {
                operator: 'AND',
                conditions: conditionConfig.conditions,
                groups: conditionConfig.groups
            };
            return await this.evaluateConditionGroup(group, instance, currentDocument);
        }

        return true; // Default to true if no valid conditions
    }

    /**
     * Evaluate a condition group with AND/OR logic and nested groups
     * @param group The condition group to evaluate
     * @param instance The Classe instance to test
     * @param currentDocument The current document context
     */
    async evaluateConditionGroup(group: ConditionGroup, instance: Classe, currentDocument?: Classe): Promise<boolean> {
        const { operator = 'AND', conditions = [], groups = [], not = false } = group;
        
        const results: boolean[] = [];

        // Evaluate direct conditions
        for (const condition of conditions) {
            const result = await this.evaluateCondition(condition, instance, currentDocument);
            results.push(result);
        }

        // Evaluate nested groups
        for (const nestedGroup of groups) {
            const result = await this.evaluateConditionGroup(nestedGroup, instance, currentDocument);
            results.push(result);
        }

        // If no conditions or groups, return true
        if (results.length === 0) {
            return !not; // Apply NOT if specified
        }

        // Apply operator logic
        let finalResult: boolean;
        if (operator === 'OR') {
            finalResult = results.some(result => result);
        } else { // AND
            finalResult = results.every(result => result);
        }

        // Apply NOT if specified
        return not ? !finalResult : finalResult;
    }

    /**
     * Check if an object is a single condition
     */
    private isCondition(obj: any): boolean {
        return obj && (
            obj.property !== undefined || 
            obj.conditionType === 'directLink' ||
            obj.conditionType === 'undirectLink' ||
            obj.type !== undefined // Condition type (equals, greaterThan, etc.)
        );
    }

    /**
     * Check if an object is a condition group
     */
    private isConditionGroup(obj: any): boolean {
        return obj && (
            obj.operator !== undefined ||
            obj.conditions !== undefined ||
            obj.groups !== undefined
        );
    }

    /**
     * Create a validation function for hierarchical conditions
     * @param conditionConfig The condition configuration
     * @param currentDocument Optional current document for context
     */
    createHierarchicalValidationFunction(conditionConfig: ConditionConfig, currentDocument?: Classe): (instance: Classe) => Promise<boolean> {
        return async (instance: Classe): Promise<boolean> => {
            return await this.evaluateConditionConfig(conditionConfig, instance, currentDocument);
        };
    }

    /**
     * Inject referencingFiles into UndirectLinkConditions recursively
     * This method should be called before evaluating conditions that contain UndirectLinkCondition
     * @param conditions Array of conditions to process
     * @param referencingFiles Pool of files to search through for undirect links
     */
    injectReferencingFiles(conditions: Condition[], referencingFiles: Classe[]): Condition[] {
        return conditions.map(condition => {
            if ('conditionType' in condition && condition.conditionType === 'undirectLink') {
                return {
                    ...condition,
                    referencingFiles: referencingFiles
                } as UndirectLinkCondition;
            }
            return condition;
        });
    }

    /**
     * Inject referencingFiles into condition groups recursively
     * @param conditionConfig The condition configuration
     * @param referencingFiles Pool of files to search through for undirect links
     */
    injectReferencingFilesInConfig(conditionConfig: ConditionConfig, referencingFiles: Classe[]): ConditionConfig {
        const result = { ...conditionConfig };

        if (result.conditions) {
            result.conditions = this.injectReferencingFiles(result.conditions, referencingFiles);
        }

        if (result.groups) {
            result.groups = result.groups.map(group => {
                const updatedGroup = { ...group };
                if (updatedGroup.conditions) {
                    updatedGroup.conditions = this.injectReferencingFiles(updatedGroup.conditions, referencingFiles);
                }
                if (updatedGroup.groups) {
                    updatedGroup.groups = updatedGroup.groups.map(nestedGroup => 
                        this.injectReferencingFilesInConfig(nestedGroup as ConditionConfig, referencingFiles) as ConditionGroup
                    );
                }
                return updatedGroup;
            });
        }

        return result;
    }

    /**
     * Get all files from vault for auto-discovery
     * This method attempts to get all Classe instances from the vault
     */
    private async getAllFilesFromVault(instance: Classe): Promise<Classe[]> {
        if (!this.vault) {
            console.warn('ConditionManager: No vault available for auto-discovery. Use referencingFiles instead or pass vault to constructor.');
            return [];
        }

        try {
            // Try to get all files from the vault
            // This will depend on the actual vault implementation
            if (typeof this.vault.getAllClasses === 'function') {
                return await this.vault.getAllClasses();
            }
            
            // Alternative method if vault has different API
            if (typeof this.vault.getFiles === 'function') {
                return await this.vault.getFiles();
            }

            console.warn('ConditionManager: Could not find method to get all files from vault');
            return [];
        } catch (error) {
            console.error('ConditionManager: Error getting files from vault:', error);
            return [];
        }
    }
}
