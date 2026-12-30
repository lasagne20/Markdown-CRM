/**
 * PlaceholderResolver : résolution des templates {a.b} utilisés dans les
 * configs d'intégration (paths, bodies HTTP, noms de fichiers PDF).
 *
 * Le contexte regroupe : propriétés de la fiche (institution), résultats
 * des appels précédents (customer, quote), settings (settings.x),
 * options du flow et valeurs système ({today}).
 */

/**
 * Lit un chemin "a.b.c" ou "results[0].id" dans un objet.
 */
function getPath(obj: any, path: string): any {
    if (!obj) { return undefined; }
    let current = obj;
    for (const segment of path.split('.')) {
        if (current === null || current === undefined) { return undefined; }
        const arrayMatch = segment.match(/^(\w+)\[(\d+)\]$/);
        if (arrayMatch) {
            current = current[arrayMatch[1]]?.[Number(arrayMatch[2])];
        } else {
            current = current[segment];
        }
    }
    return current;
}

/**
 * Extrait un chemin dans une réponse. Retourne null si absent
 * (ex: pick "results[0]" sur une liste vide).
 */
export function pickPath(data: any, path: string): any {
    const value = getPath(data, path);
    return (value === undefined || value === null) ? null : value;
}

export class PlaceholderResolver {
    private context: Record<string, any>;

    constructor(context: Record<string, any>) {
        this.context = {
            ...context,
            today: context.today || new Date().toISOString().split('T')[0]
        };
    }

    /**
     * Résout une chaîne : "{customer.id} - {quote.total}" -> "42 - 500".
     * Valeurs absentes -> chaîne vide. Sans placeholder -> inchangé.
     *
     * Arithmétique inline : "{a.b - c.d}" (ou +) entre deux champs
     * numériques donne le résultat du calcul ; tout autre cas retombe
     * sur la simple substitution.
     */
    resolveString(template: string): string {
        return template.replace(/\{([^{}]+)\}/g, (_match, rawPath: string) => {
            const raw = rawPath.trim();
            const arithmetic = raw.match(/^([\w.[\]]+)\s*([+-])\s*([\w.[\]]+)$/);
            if (arithmetic) {
                const a = getPath(this.context, arithmetic[1]);
                const b = getPath(this.context, arithmetic[3]);
                if (a !== undefined && a !== null && b !== undefined && b !== null) {
                    const na = Number(a);
                    const nb = Number(b);
                    if (Number.isFinite(na) && Number.isFinite(nb)) {
                        return String(arithmetic[2] === '+' ? na + nb : na - nb);
                    }
                }
            }
            const value = getPath(this.context, raw);
            return (value === undefined || value === null) ? '' : String(value);
        });
    }

    /**
     * Résout récursivement un objet (body HTTP, headers) :
     * les chaînes sont résolues, les autres types restent intacts.
     */
    resolveObject<T>(obj: T): T {
        if (obj === null || obj === undefined) { return obj; }
        if (typeof obj === 'string') { return this.resolveString(obj) as unknown as T; }
        if (Array.isArray(obj)) {
            return obj.map(item => this.resolveObject(item)) as unknown as T;
        }
        if (typeof obj === 'object') {
            const result: Record<string, any> = {};
            for (const [key, value] of Object.entries(obj as Record<string, any>)) {
                result[key] = this.resolveObject(value);
            }
            return result as unknown as T;
        }
        return obj;
    }
}
