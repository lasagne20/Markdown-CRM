/**
 * Sanitisation des valeurs écrites dans un frontmatter.
 *
 * Le sérialiseur YAML d'Obsidian (processFrontMatter) n'échappe pas les
 * retours chariot : une valeur contenant \r est réécrite telle quelle à la
 * prochaine mise à jour, la quote est "coupée" sur deux lignes et le YAML
 * devient invalide — le metadataCache ne parse plus rien, le fichier perd
 * toutes ses propriétés. Un LF seul est en revanche sérialisé en scalaire
 * multi-ligne valide.
 *
 * On normalise donc CRLF et CR en LF, et on retire les autres caractères
 * de contrôle interdits par YAML (hors LF et TAB).
 */
const CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

export function sanitizeFrontmatterValue(value: any): any {
    if (typeof value === 'string') {
        return value.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '');
    }
    if (Array.isArray(value)) {
        return value.map((v) => sanitizeFrontmatterValue(v));
    }
    if (value && typeof value === 'object') {
        const result: Record<string, any> = {};
        for (const key of Object.keys(value)) {
            result[key] = sanitizeFrontmatterValue((value as Record<string, any>)[key]);
        }
        return result;
    }
    return value;
}
