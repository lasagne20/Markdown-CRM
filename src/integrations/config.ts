/**
 * Déclaration d'une intégration (YAML dans le vault :
 * Outils/Obsidian/Config/Integrations/<Outil>.yaml) : settings rendus
 * dynamiquement par le plugin, mapping des opérations HTTP et rangement
 * du résultat. Le chargement vit dans IntegrationConfigLoader.
 */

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
    /** Déclaration d'authentification — voir auth.ts / AuthManager */
    auth?: import('./auth').AuthConfig;
    /** Transport injecté — voir http.ts */
    http?: { baseUrl: string; headers?: Record<string, string> };
    operations: OperationsConfig;
    result?: ResultConfig;
}
