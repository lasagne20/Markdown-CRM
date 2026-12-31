/**
 * Contrat du transport HTTP injecté dans les intégrations.
 *
 * La lib reste pure et testable : le plugin branchera `requestUrl`
 * d'Obsidian dessus (voir ObsidianHttpTransport côté plugin).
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
