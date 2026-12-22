/**
 * Helpers partagés par les widgets display (agenda, kanban...).
 */

/**
 * Parse une valeur de date en Date locale. Formats supportés :
 * "YYYY-MM-DD" (stockage DateProperty), "DD/MM/YYYY", autres chaînes
 * via new Date(). Retourne null si absent/invalide.
 */
export function parseAgendaDate(value: any): Date | null {
    if (value === null || value === undefined || value === '') {
        return null;
    }
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? null : value;
    }
    const str = String(value).trim();
    let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
        return new Date(+m[1], +m[2] - 1, +m[3]);
    }
    m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
        return new Date(+m[3], +m[2] - 1, +m[1]);
    }
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
}

/** Clé locale YYYY-MM-DD (comparaison au jour près) */
export function dateKey(date: Date): string {
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${mm}-${dd}`;
}

/** Couleurs nommées d'Obsidian → variables CSS du thème */
const OBSIDIAN_COLORS = new Set([
    'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple',
    'pink', 'black', 'white'
]);

export function crmColor(color: string): string {
    return OBSIDIAN_COLORS.has(color) ? `var(--color-${color})` : color;
}

/** Texte d'un lien [[cible|alias]] → alias sinon cible */
export function linkText(value: any): string {
    const str = value === null || value === undefined ? '' : String(value).trim();
    const m = str.match(/^\[\[(.*?)(?:\|([^]]+))?\]\]$/);
    if (m) {
        return (m[2] ?? m[1]).trim();
    }
    return str;
}

/**
 * Résout une borne de bucket de dates en Date locale (minuit).
 * Mots-clés : today, yesterday, tomorrow, startOfWeek, endOfWeek,
 * startOfMonth, endOfMonth, startOfYear, endOfYear — avec offset
 * optionnel en jours ("today+7", "endOfWeek+1"). Sinon date absolue
 * ("YYYY-MM-DD") ou Date. Retourne null si non résoluble.
 */
export function resolveDateBoundary(value: any): Date | null {
    if (value === null || value === undefined || value === '') {
        return null;
    }
    if (value instanceof Date) {
        return value;
    }
    const str = String(value).trim();
    const m = /^(today|yesterday|tomorrow|startOfWeek|endOfWeek|startOfMonth|endOfMonth|startOfYear|endOfYear)(?:([+-])(\d+))?$/.exec(str);
    if (!m) {
        return parseAgendaDate(str);
    }
    const [, keyword, sign, offsetStr] = m;
    const offset = offsetStr ? parseInt(offsetStr, 10) * (sign === '-' ? -1 : 1) : 0;
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = now.getDate();
    const first = 1; // lundi
    switch (keyword) {
        case 'today':
            return new Date(year, month, day + offset);
        case 'yesterday':
            return new Date(year, month, day - 1 + offset);
        case 'tomorrow':
            return new Date(year, month, day + 1 + offset);
        case 'startOfWeek': {
            const dow = now.getDay();
            const delta = (dow - first + 7) % 7;
            return new Date(year, month, day - delta + offset);
        }
        case 'endOfWeek': {
            const dow = now.getDay();
            const delta = (dow - first + 7) % 7;
            return new Date(year, month, day - delta + 6 + offset);
        }
        case 'startOfMonth':
            return new Date(year, month + offset, 1);
        case 'endOfMonth':
            return new Date(year, month + offset + 1, 0);
        case 'startOfYear':
            return new Date(year + offset, 0, 1);
        case 'endOfYear':
            return new Date(year + offset, 11, 31);
        default:
            return null;
    }
}
