/**
 * Types des intégrations configurables (facturation, LLM, custom).
 *
 * Une intégration est décrite par un YAML dans le vault
 * (Outils/Obsidian/Config/Integrations/<Outil>.yaml) : settings déclarés
 * (rendus dynamiquement par le plugin), auth, mapping des opérations
 * HTTP et rangement du résultat. Le transport HTTP est injecté
 * (requestUrl côté plugin) : la lib reste pure et testable.
 */

export interface HttpRequest {
    method: string;
    url: string;                    // URL complète sans query string
    headers?: Record<string, string>;
    query?: Record<string, any>;     // le transport encode et append
    body?: any;
}

export interface HttpResponse {
    status: number;
    headers?: Record<string, string>;
    data?: any;                     // JSON parsé ou texte
    bytes?: Uint8Array | ArrayBuffer; // réponse binaire (PDF)
}

export interface HttpTransport {
    request(req: HttpRequest): Promise<HttpResponse>;
}

export type SettingType = 'secret' | 'text' | 'number';

export interface IntegrationSettingDecl {
    label: string;
    type: SettingType;
    required?: boolean;
    help?: string;
    default?: any;
}

/**
 * Spécification déclarative d'un appel HTTP.
 * Les placeholders {a.b} sont résolus au moment de l'appel.
 */
export interface EndpointSpec {
    method: string;
    path: string;                      // relatif au baseUrl
    query?: Record<string, any>;
    body?: any;
    headers?: Record<string, string>;
    response?: 'json' | 'html' | 'binary';
    pick?: string;                    // extraction dans la réponse : "results[0]"
    extract?: string;                  // idem pick (alias sémantique pour chat etc.)
    /**
     * Normalisation d'un tableau pické : chaque élément devient un objet
     * résolu avec des placeholders {item.*}.
     * Ex: name: "{item.nom_complet}", siret: "{item.siege.siret}"
     */
    map?: Record<string, string>;
}

export interface AuthConfig {
    type: 'jwt-refresh' | 'static-key';
    /** Nom du setting contenant le token (lu via integrations.<outil>.<token>) */
    token?: string;
    refresh?: {
        method: string;
        url: string;
        body?: any;
        headers?: Record<string, string>;
        extract?: string;
    };
    /** Headers résolus avec {token} (static-key) ou {access} (jwt-refresh) */
    header?: Record<string, string>;
    /** "refresh" : invalider et re-tenter une fois après un 401 */
    on401?: string;
}

export interface OperationsConfig {
    quote?: {
        create?: EndpointSpec;
        update?: EndpointSpec;
        preview?: EndpointSpec;
        validate?: EndpointSpec;
        pdf?: EndpointSpec;
        delete?: EndpointSpec;
    };
    sender?: { list?: EndpointSpec };
    company?: { search?: EndpointSpec };
    customer?: { match?: EndpointSpec; create?: EndpointSpec; update?: EndpointSpec };
    line?: { create?: EndpointSpec; update?: EndpointSpec; delete?: EndpointSpec };
    sync?: { list?: EndpointSpec; id?: string; status?: string };
    chat?: EndpointSpec;
    [key: string]: any;
}

export interface ResultAttachConfig {
    /** ObjectProperty de la fiche (ex: financeurs) */
    property: string;
    /** Champ de l'entrée comparé à la valeur du client (ex: financeur) */
    entryMatch?: string;
    /** Champ recevant le chemin du PDF (ex: devis, MediaProperty) */
    field: string;
    /** Champ caché recevant l'id du document côté outil (ex: iptId) */
    idField?: string;
}

export interface ResultConfig {
    pdfFolder?: string;
    pdfName?: string;
    attach?: ResultAttachConfig;
}

export interface IntegrationConfig {
    name: string;
    type: 'invoicing' | 'llm' | 'custom';
    icon?: string;
    enabled?: boolean;
    settings?: Record<string, IntegrationSettingDecl>;
    auth?: AuthConfig;
    http?: { baseUrl: string; headers?: Record<string, string> };
    operations: OperationsConfig;
    result?: ResultConfig;
}

/**
 * Écriture différée à la validation d'un devis : montant calculé
 * depuis la réponse de l'outil (placeholders {quote.*}, arithmétique
 * inline "{a - b}") vers une entrée d'une ObjectProperty de la fiche.
 */
export interface WriteBackRule {
    /** ObjectProperty cible (ex: financeurs, partenariats) */
    property: string;
    /**
     * Champ de l'entrée comparé au lien client (ex: financeur) ou
     * "firstEmpty" : première entrée dont amountField est vide.
     */
    entryMatch?: string;
    /** Champ de l'entrée recevant le montant (ex: montant) */
    amountField: string;
    /** Montant : template de placeholders (ex: "{quote.subtotal}") */
    amount: string;
}

/**
 * Variante scalaire : écrit une valeur simple (avec placeholders)
 * dans une propriété de la fiche (ex: etat = "Devis envoyé").
 */
export interface WriteBackScalarRule {
    /** Propriété cible (ex: etat) */
    property: string;
    /** Valeur : template de placeholders (ex: "Devis {quote.invoice_number}") */
    value: string;
}

/** Paramètres passés à un flow (depuis IntegrationAction ou le plugin) */
export interface FlowParams {
    instance?: any;
    with?: Record<string, any>;
    /** Lien client explicite (sélection dans le modal) : prime sur with.customer */
    customerLink?: string;
    /** Données client enrichies (siret, adresse...) : priment sur la note liée */
    customerData?: Record<string, any>;
    /** Écritures à la validation du devis (config du process CRM) */
    writeBack?: Array<WriteBackRule | WriteBackScalarRule>;
    lines?: Array<{
        name: string;
        unitPrice: string;
        quantity?: string;
        unit?: string;
        taxPercent?: string;
        /** Sous-description affichée sous la ligne (ex: additional_info) */
        description?: string;
    }>;
    /**
     * Remise globale du devis : passe telle quelle dans le contexte des
     * placeholders ({discount.label}, {discount.percent}...) ; les champs
     * non résolus sont omis du body. Ex: { label, percent, type, taxType }
     */
    discount?: Record<string, string>;
    quote?: any;
    customer?: any;
    options?: Record<string, any>;
    prompt?: string;
    [key: string]: any;
}
