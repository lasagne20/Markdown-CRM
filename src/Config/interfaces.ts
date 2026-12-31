import { Condition } from './ConditionManager';

export interface PropertyConfig {
    type: string;
    title?: string; // Display name for the property
    classes?: string[];
    icon?: string;
    options?: any[];
    properties?: { [key: string]: PropertyConfig } | PropertyTableRow[];
    hint?: string;
    defaultValue?: any;
    quickSelect?: string[] | string; // Pour DateProperty - boutons de sélection rapide (yesterday, today, tomorrow, next-week, 2-week, 1-month, 6-month, delete=vide la date), indépendant de defaultValue
    formula?: string; // Pour FormulaProperty
    children?: boolean; // Pour FormulaProperty - injecte `enfants` (valeurs des propriétés de chaque fiche enfant) dans la formule
    display?: 'object' | 'table' | 'tabs'; // Pour ObjectProperty - mode d'affichage simple
    displayContainer?: DisplayContainer; // Pour ObjectProperty - configuration avancée personnalisée
    static?: boolean; // Pour rendre une propriété non-modifiable
    unit?: string; // Pour NumberProperty - unité de mesure (€, kg, %, etc.)
    aliases?: string[]; // Old property names for automatic migration
    tooltip?: string; // Tooltip text to display on icon hover
    conditions?: Condition[]; // Conditions for filtering FileProperty and MultiFileProperty selections
    allowMove?: boolean; // Pour ObjectProperty - activer/désactiver le drag-and-drop (default: true)
    appendFirst?: boolean; // Pour ObjectProperty - ajouter les nouveaux items en premier (default: false)
    /**
     * Pour ObjectProperty - boutons rendus dans chaque entrée
     * (ex: "Générer devis" par financeur). Le clic exécute le process
     * avec l'entrée comme contexte ({entry.champ} dans les `with`).
     */
    entryButtons?: Array<{ label?: string; icon?: string; process?: string; className?: string }>;
    /**
     * Pour ObjectProperty - boutons rendus dans l'en-tête, juste après
     * le "+" (ex: "Générer devis" au niveau des financeurs). Le process
     * s'exécute sans contexte d'entrée.
     */
    headerButtons?: Array<{ label?: string; icon?: string; process?: string; className?: string }>;
    derivedFrom?: string; // Pour RangeDateProperty - chemin des dates dérivées (ex: "animations.date") : range min-max calculé, readonly quand résolu
}

export interface PropertyTableRow {
    name: string;
    type: string;
    icon?: string;
    default?: any;
    classes?: string;
    options?: string;
    formula?: string;
    display?: string;
}

export interface SelectOption {
    name: string;
    color: string;
    aliases?: string[];
}

export interface TabConfig {
    name: string;
    properties: string[];
}

export interface TableColumnConfig {
    name: string;
    propertyName?: string;
    sort?: 'asc' | 'desc'; // Direction du tri par défaut (le tri est toujours activé)
    width?: string; // Largeur de la colonne (ex: '30%', '120px') — les colonnes sans width se partagent l'espace restant
    openFileOnClick?: boolean; // la cellule ouvre la fiche au clic (Ctrl+clic ou clic molette = nouvel onglet) — pour les colonnes non-_fileName (ex: nom calculé)
}

export interface TableSourceConfig {
    class: string; // Peut être "ClassName" ou "ClassName.propertyName" pour les ObjectProperty
    smartFilter?: 'all' | 'children' | 'parent' | 'siblings' | 'roots';
    conditions?: Condition[];
}

export interface TableTotalConfig {
    column: string;
    formula: 'sum' | 'average' | 'avg' | 'count' | 'countDistinct' | 'min' | 'max' | string;
    propertyName?: string; // Property to calculate on (for sum, avg, min, max)
}

// Base interface for all display items
interface BaseDisplayItem {
    type: 'property' | 'button' | 'line' | 'column' | 'tabs' | 'fold' | 'table' | 'number' | 'map' | 'timeline' | 'circle' | 'dataTable' | 'agenda' | 'kanban';
    conditions?: Condition[]; // Conditions that must all be true for this item to be displayed
}

// Property display item
export interface PropertyDisplayItem extends BaseDisplayItem {
    type: 'property';
    name: string;
    title?: string; // Custom display title
    static?: boolean;
    display?: string; // Display mode for ObjectProperty: "object", "table", or "list"
    appendFirst?: boolean; // Pour ObjectProperty - afficher les items dans l'ordre inverse (newest first)
}

// Button display item
export interface ButtonDisplayItem extends BaseDisplayItem {
    type: 'button';
    label: string;
    process: string;
    icon?: string;
    className?: string;
}

// Container display items (line, column)
export interface ContainerDisplayItem extends BaseDisplayItem {
    type: 'line' | 'column';
    className?: string;
    title?: string;
    items: DisplayItem[];
}

// Tabs display item
export interface TabsDisplayItem extends BaseDisplayItem {
    type: 'tabs';
    className?: string;
    title?: string;
    // Si true : seul l'onglet actif est rendu immédiatement, les autres sont
    // rendus en arrière-plan (sans bloquer l'affichage de la page)
    lazy?: boolean;
    tabs: Array<{
        name: string;
        items: DisplayItem[];
    }>;
}

// Fold display item
export interface FoldDisplayItem extends BaseDisplayItem {
    type: 'fold';
    title: string;
    className?: string;
    items: DisplayItem[];
}

// Table display item
export interface TableDisplayItem extends BaseDisplayItem {
    type: 'table';
    title?: string;
    className?: string;
    source: TableSourceConfig;
    columns?: TableColumnConfig[];
    totals?: TableTotalConfig[];
    hideFileName?: boolean; // ne pas ajouter automatiquement la colonne "Fichier" (_fileName) quand aucune colonne ne la déclare
}

// Number display item (circular progress with number)
export interface NumberDisplayItem extends BaseDisplayItem {
    type: 'number';
    title?: string;
    className?: string;
    
    // Data source with filtering (like tables)
    source: TableSourceConfig; // Source class and smart filter
    formula: 'sum' | 'average' | 'avg' | 'count' | 'countDistinct' | 'min' | 'max' | 'percent'; // Required for calculation
    propertyName?: string; // Property to calculate on (for sum, avg, min, max, percent)
    
    // Display options
    unit?: string; // Unit to display (ex: %) - defaults to '%' for percent formula
    label?: string; // Label below the circle
    size?: number; // Size in px (default: 96)
    color?: string; // Fill color (default: var(--interactive-accent))
    max?: number | string | MaxCalculationConfig; // Maximum value: number, property name (e.g., "budget" or "items[0].total"), or calculation config
    display?: 'ring' | 'plain' | 'bar'; // Visual variant: ring (default), plain (big number without circle), bar (horizontal progress bar)
    prefix?: string; // Text before the number (e.g. "≈ ")
    suffix?: string; // Text after the number and unit (e.g. " HT")
    thousandsSeparator?: string; // Thousands separator, default: " " (space); set "" to disable
}

// Map display item (interactive map with markers)
export interface MapDisplayItem extends BaseDisplayItem {
    type: 'map';
    title?: string;
    className?: string;
    
    // Data source with filtering (like tables and numbers)
    source: TableSourceConfig;
    
    // Configuration des coordonnées
    coordinates: {
        latitude?: string;      // nom de la propriété latitude
        longitude?: string;     // nom de la propriété longitude  
        address?: string;       // nom de la propriété adresse (alternative, supports {fileName} placeholder)
        locationProperty?: string;  // chemin vers un Lieu (ex: "clients[0].client") — coords lues dans les données geo.json, remonte via .parent si le Lieu n'en a pas
        geoFile?: string;       // fichier de données geo (par défaut: data/geo.json du config de la classe Lieu)
    };
    
    // Configuration du marqueur
    marker?: {
        properties?: (string | { property: string; label?: string })[]; // liste des propriétés à afficher (string ou objet avec label)
        colorProperty?: string; // propriété pour la couleur
    };
    
    // Configuration de la map
    center?: [number, number];
    zoom?: number;
    height?: string;
    width?: string;
    
    // Contour du lieu courant
    boundary?: {
        enabled: boolean;           // afficher le contour du lieu
        property?: string;          // propriété contenant les coordonnées (par défaut: utilise data/geo.json)
        geoFile?: string;           // fichier de contours dédié (ex: data/geo-contours.json) - évite de charger le gros fichier combiné
        fillColor?: string;         // couleur de remplissage
        fillOpacity?: number;       // opacité du remplissage (0-1)
        color?: string;             // couleur du contour
        weight?: number;            // épaisseur du contour
        opacity?: number;           // opacité du contour (0-1)
        dashArray?: string;         // style de trait (ex: "5, 10" pour pointillé)
    };
    
    // Géocodage
    geocoding?: {
        enabled: boolean;       // activer le géocodage automatique pour les adresses
    };
}

// Configuration for calculating max value dynamically
export interface MaxCalculationConfig {
    source: TableSourceConfig; // Source for max calculation (can be different from main source)
    formula: 'sum' | 'average' | 'avg' | 'count' | 'countDistinct' | 'min' | 'max' | 'percent'; // Formula for max calculation
    propertyName?: string; // Property to calculate on
}

// Timeline display item: journal d'une ObjectProperty fusionné
// chronologiquement avec d'autres sources (entrées d'ObjectProperty
// d'autres fiches, éditables avec write-back, ou fiches dérivées en
// lecture seule - ex: suivie + suivis des personnes + actions)
export interface TimelineDisplayItem extends BaseDisplayItem {
    type: 'timeline';
    title?: string;
    className?: string;
    // ObjectProperty du fichier courant : le journal manuel, toujours éditable
    property: string;
    // Libellé de la colonne _source pour les lignes locales
    label?: string;
    // Sens du tri chronologique (desc = plus récent en premier, défaut)
    sort?: 'asc' | 'desc';
    // Sous-propriété portant la chronologie (défaut : "date")
    sortProperty?: string;
    // Colonnes affichées (défaut : toutes les sous-propriétés du journal) ;
    // property peut être une pseudo-colonne : _source (origine de la ligne)
    // ou _name (lien vers la fiche). title = renommage.
    columns?: { property: string; title?: string }[];
    // Sources additionnelles fusionnées dans la timeline
    sources?: TimelineSourceConfig[];
}

// Source additionnelle d'une timeline
export interface TimelineSourceConfig {
    // Classe des fiches à résoudre (source de table) ; absent = fichier courant
    class?: string;
    smartFilter?: TableSourceConfig['smartFilter'];
    conditions?: TableSourceConfig['conditions'];
    groups?: any[];
    // ObjectProperty de chaque fiche résolue : une ligne par entrée,
    // éditable avec write-back chez la fiche. Absent : les fiches
    // elles-mêmes sont les lignes, en lecture seule.
    property?: string;
    // Libellé de la colonne _source pour les lignes de cette source
    label?: string;
    // Propriété de la fiche portant la date de tri (défaut : sortProperty)
    dateProperty?: string;
    // Colonne où afficher un lien vers la fiche (lignes dérivées)
    nameColumn?: string;
    // Valeurs fixes pour les colonnes absentes d'une ligne (lignes dérivées)
    defaults?: Record<string, any>;
}

// Circle display item : graphique circulaire (donut) des chiffres clés,
// segments groupés par la valeur d'une propriété (ex: etat)
export interface CircleDisplayItem extends BaseDisplayItem {
    type: 'circle';
    title?: string;
    className?: string;
    source: TableSourceConfig;
    // Propriété groupante : une part par valeur (les fichiers sans valeur
    // partagent un segment isolé "—")
    groupBy: string;
    // Calcul par segment - même mécanique que les number items
    value?: {
        formula: 'sum' | 'average' | 'avg' | 'count' | 'countDistinct' | 'min' | 'max';
        propertyName?: string;
        unit?: string;
    };
    // Libellé sous le total au centre
    centerLabel?: string;
    // Diamètre du donut en px (défaut : 120)
    size?: number;
    // Légende sous le donut (défaut : true)
    legend?: boolean;
    // Couleurs explicites par valeur du groupBy (repli : options du
    // SelectProperty groupé, sinon palette)
    colors?: { [value: string]: string };
    // Séparateur de milliers (ex: " ")
    thousandsSeparator?: string;
}

// Union type for all display items
export type DisplayItem =
    | PropertyDisplayItem
    | ButtonDisplayItem
    | ContainerDisplayItem
    | TabsDisplayItem
    | FoldDisplayItem
    | TableDisplayItem
    | NumberDisplayItem
    | MapDisplayItem
    | TimelineDisplayItem
    | CircleDisplayItem
    | DataTableDisplayItem
    | AgendaDisplayItem
    | KanbanDisplayItem;

/**
 * Agenda : calendrier multi-vues (month / week / list) des événements
 * d'une classe. Les événements sont soit les fiches (dateProperty lu
 * sur la fiche), soit les ENTRÉES d'une ObjectProperty de chaque fiche
 * (source.property, ex : animations d'une Action — une entrée = un
 * événement). Navigation locale (pas de re-résolution), vue persistée,
 * premier jour de semaine selon la locale.
 */
export interface AgendaDisplayItem extends BaseDisplayItem {
    type: 'agenda';
    title?: string;
    className?: string;
    // Vue initiale (défaut : month) ; les vues proposées par le
    // sélecteur (défaut : toutes)
    defaultView?: 'month' | 'week' | 'list';
    views?: ('month' | 'week' | 'list')[];
    // Source de table (class, smartFilter, groups...) ; property =
    // ObjectProperty dont chaque entrée est un événement
    source: {
        class: string;
        property?: string;
        smartFilter?: string;
        groups?: any[];
        conditions?: any[];
        operator?: 'AND' | 'OR';
    };
    // Propriété portant la date d'un événement (défaut : "date") ;
    // relative à l'entrée en mode entrées, à la fiche sinon
    dateProperty?: string;
    // Personnalisation des pastilles
    event?: {
        // '_fileName' (défaut) = nom de la fiche ; sinon nom de propriété
        title?: string;
        // Propriété SelectProperty : la couleur de l'option colorie la
        // pastille
        color?: string;
        // Propriété dont l'icône décorée la pastille
        icon?: string;
    };
    // Section "À planifier" (événements sans date) en vue list (défaut : vrai)
    listUndated?: boolean;
    // Pastilles max par case en vue mois (défaut : 4), puis "+N de plus"
    maxEventsPerDay?: number;
}

/**
 * Kanban : colonnes de cartes dynamiques. Colonnes = options d'une
 * propriété SelectProperty (groupBy: <propriété>, vides incluses,
 * ordre et couleurs des options) ou créneaux de dates (groupBy: date
 * + dateBuckets from/to en mots-clés de date, premier matché). En
 * mode état, si la source filtre groupBy par equalsAny/equals,
 * seules les valeurs du filtre deviennent des colonnes : un drop ne
 * peut donc jamais exclure une fiche du filtre. Les cartes sont les
 * fiches d'une source de table ; tri par date croissante dans chaque
 * colonne. Clic sur une carte = ouvrir la fiche.
 *
 * Drag & drop d'une carte vers une colonne écrit sur la fiche :
 * mode état -> la valeur de groupBy devient le nom de la colonne ;
 * mode date -> dateProperty reçoit une date concrète dérivée du
 * bucket (borne from, sinon to — ex : "Cette semaine" -> tomorrow,
 * "Plus tard" -> endOfWeek+1 = lundi suivant) ; un bucket undated
 * efface la date. Le plateau se re-rend localement.
 */
export interface KanbanDisplayItem extends BaseDisplayItem {
    type: 'kanban';
    title?: string;
    className?: string;
    // Source de table (class, smartFilter, groups, conditions...)
    source: {
        class: string;
        smartFilter?: string;
        groups?: any[];
        conditions?: any[];
        operator?: 'AND' | 'OR';
    };
    // 'date' = mode créneaux ; sinon nom de la propriété SelectProperty
    groupBy: string;
    // Propriété portant la date de tri (défaut : "date") ; en mode
    // date, c'est la date rattachée aux buckets
    dateProperty?: string;
    // Mode date uniquement : une colonne par bucket. from/to incluses
    // (mots-clés today/startOfWeek/endOfWeek... avec offset "+N", ou
    // dates absolues) ; undated: true capte les fiches sans date.
    dateBuckets?: {
        name: string;
        color?: string;
        from?: string;
        to?: string;
        undated?: boolean;
    }[];
    // Personnalisation des cartes
    card?: {
        // '_fileName' (défaut) = nom de la fiche ; sinon propriété
        // (formules OK, ex : "nom")
        title?: string;
        // Ligne secondaire (valeur brute de la propriété)
        subtitle?: string;
        // Pastille avec la valeur, fond de couleur de l'option
        badge?: string;
    };
    // Cartes max par colonne (défaut : illimité), puis "+N de plus"
    maxCards?: number;
}

/**
 * Table de DONNÉES (entrées JSON de la section data d'une classe) :
 * entrées attachées à la fiche courante par leur champ "parent" —
 * pas des fichiers md. Rendu distinct (badge « Données ») avec un
 * bouton de création de fiche par ligne ; les entrées ayant déjà
 * une fiche sont omises.
 */
export interface DataTableDisplayItem extends BaseDisplayItem {
    type: 'dataTable';
    title?: string;
    className?: string;
    source: { class: string };
    columns: { name?: string; propertyName: string }[];
}

export interface DisplayConfig {
    items?: DisplayItem[]; // Legacy format
    containers?: DisplayItem[]; // New format with containers array
}

// Alias for backward compatibility
export type DisplayContainer = DisplayConfig;

export interface SubClassConfig {
    name: string;
    icon?: string;
    properties?: { [key: string]: PropertyConfig };
}

export interface DataSourceConfig {
    file: string; // Path to JSON file relative to config directory
    dynamic?: boolean; // If true, watch for file changes and reload data automatically
}

export interface PopulateConfig {
    property: string; // Name of the property to populate
    title: string; // Title/prompt to show to the user
    required?: boolean; // If true, user cannot skip this field
    fallback?: PopulateConfig; // Alternative populate config if this one is not filled
    /**
     * Contextual creation, resolved against the current note:
     * - 'current': the prompt opens pre-filled with the current note
     *   (Enter confirms it, typing replaces it, Escape falls through to
     *   the fallback)
     * - 'auto': the value is pre-filled from the current note and the
     *   prompt is skipped entirely (direct creation)
     * Applies only when the current note's class is accepted by the
     * property; otherwise the normal prompt (and fallback) applies.
     */
    context?: 'current' | 'auto';
}

export interface ProcessConfig {
    name: string;
    description?: string;
    triggers?: ('onCreate' | 'onUpdate' | 'onDelete' | 'onPropertyChange')[];
    conditions: any[]; // Conditions from ConditionManager
    actions: any[]; // Actions from ProcessManager
}

export interface SearchChipConfig {
    name: string;          // Property name to display as a chip
    color?: string;        // CSS color for the icon+value (SelectProperty chips use the option color by default)
}

export interface SearchConfig {
    properties?: (string | SearchChipConfig)[];  // Properties highlighted as chips in search results
    sort?: string;                              // Property used to sort results when the query is empty
    sortDirection?: 'asc' | 'desc';
    titleTemplate?: string;                     // Rename template (e.g. "{animations[0].date} - Action - {current}"): the prefix before {current} is stripped from the displayed title
}

export interface ClassConfig {
    className: string;
    classIcon: string;
    extend?: string; // Name of the parent class to extend from
    parent?: {
        property: string; // Name of the property that defines the parent (FileProperty, ObjectProperty, or MultiFileProperty)
        folder?: string; // Optional subfolder name in parent's folder where this file should be placed
    };
    parents?: Array<{ // Support multiple parents with fallback
        property: string;
        folder?: string;
    }>;
    folder?: string; // Subfolder in vault for this class
    subClassesProperty?: {
        name: string;
        subClasses: SubClassConfig[];
    };
    properties: { [key: string]: PropertyConfig };
    display?: DisplayConfig;
    data?: DataSourceConfig[]; // Data sources for pre-populating instances
    populate?: PopulateConfig[]; // Properties to prompt for during file creation
    process?: ProcessConfig[]; // Automated processes to run on triggers
    rename?: string; // Template for renaming files (e.g., "{date} - {client} - {current}")
    search?: SearchConfig; // Search modal customization (chips, sort, title)
}