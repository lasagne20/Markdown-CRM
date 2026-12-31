/**
 * Authentification des intégrations. La logique (refresh JWT, clé
 * statique, retry sur 401) vit dans AuthManager.ts ; ces types en
 * décrivent la déclaration YAML (voir AuthManager).
 */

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
