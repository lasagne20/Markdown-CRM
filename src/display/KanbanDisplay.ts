import { IApp } from '../interfaces/IApp';
import { resolvePropertyValue } from '../utils/resolvePropertyValue';
import { parseAgendaDate, dateKey, crmColor, linkText, resolveDateBoundary } from './displayUtils';

/**
 * KanbanDisplay : widget kanban dynamique.
 *
 * Colonnes = groupes d'une propriété SelectProperty (mode état, une
 * colonne par option, vides incluses, ordre et couleurs des options)
 * ou créneaux de dates (mode date, dateBuckets with from/to en
 * mots-clés de date, premier bucket matché).
 *
 * Les cartes sont les fiches d'une source de table (class +
 * smartFilter/conditions/groups, current). Tri par date croissante
 * dans chaque colonne (sans date en dernier). Titre/sous-titre/badge
 * passent par resolvePropertyValue (métadonnée puis property.read :
 * les formules comme "nom" fonctionnent). Clic sur une carte ouvre
 * la fiche (ctrl/clic-molette = nouvel onglet).
 *
 * Les fiches sont résolues UNE fois au render : pas de re-résolution.
 */

interface KanbanCard {
    title: string;
    subtitle?: string;
    badge?: string;
    badgeColorClass?: string;
    color?: string;
    date: Date | null;
    filePath?: string;
}

interface KanbanColumn {
    name: string;
    color?: string;
    cards: KanbanCard[];
}

export class KanbanDisplay {
    private app: IApp;
    private resolveFiles: (source: any, currentInstance?: any) => Promise<any[]>;

    private container!: HTMLElement;

    constructor(
        app: IApp,
        resolveFiles: (source: any, currentInstance?: any) => Promise<any[]>
    ) {
        this.app = app;
        this.resolveFiles = resolveFiles;
    }

    async render(item: any, currentInstance?: any): Promise<HTMLElement> {
        const fiches = await this.resolveFiles(item.source, currentInstance);
        const columns = await this.extractColumns(item, fiches);

        this.container = document.createElement('div');
        this.container.classList.add('crm-kanban-container');
        if (item.className) {
            this.container.classList.add(item.className);
        }
        if (item.title) {
            const title = document.createElement('div');
            title.classList.add('crm-kanban-title');
            title.textContent = item.title;
            this.container.appendChild(title);
        }

        const board = document.createElement('div');
        board.classList.add('crm-kanban-board');
        for (const column of columns) {
            board.appendChild(this.renderColumn(item, column));
        }
        this.container.appendChild(board);
        return this.container;
    }

    // ------------------------------------------------------------------
    // Extraction des colonnes et des cartes
    // ------------------------------------------------------------------

    private async extractColumns(item: any, fiches: any[]): Promise<KanbanColumn[]> {
        const groupBy = item.groupBy;
        if (groupBy === 'date') {
            return await this.extractDateColumns(item, fiches);
        }
        return await this.extractStateColumns(item, fiches, groupBy);
    }

    /**
     * Mode état : une colonne par option de la propriété SelectProperty
     * (ordre et couleurs des options, vides incluses). Les valeurs sans
     * option obtiennent une colonne en fin de tableau. Sans définition
     * de propriété : colonnes par valeurs distinctes dans l'ordre de
     * première rencontre.
     */
    private async extractStateColumns(item: any, fiches: any[], groupBy: string): Promise<KanbanColumn[]> {
        const options = this.firstPropertyDef(fiches, groupBy)?.options as any[] | undefined;
        const columns = new Map<string, KanbanColumn>();
        const order: string[] = [];
        const push = (name: string, color?: string) => {
            if (!columns.has(name)) {
                columns.set(name, { name, color, cards: [] });
                order.push(name);
            }
        };
        if (Array.isArray(options)) {
            for (const option of options) {
                push(option.name, option.color ? crmColor(option.color) : undefined);
            }
        }
        for (const fiche of fiches) {
            const value = linkText(await resolvePropertyValue(fiche, groupBy));
            if (value === null || value === undefined || value === '') {
                continue;
            }
            const optionColor = options?.find((opt) => opt.name === value)?.color;
            push(String(value), optionColor ? crmColor(optionColor) : undefined);
            const card = await this.extractCard(item, fiche);
            columns.get(String(value))!.cards.push(card);
        }
        return order.map((name) => columns.get(name)!);
    }

    /**
     * Mode date : une colonne par dateBuckets. Un bucket matche une
     * fiche si sa date (day granularity) est dans [from, to] (bornes
     * incluses, mots-clés de date ou absolues) ; "undated: true" capte
     * les fiches sans date. Premier bucket matché gagne. Fiches sans
     * bucket : non affichées.
     */
    private async extractDateColumns(item: any, fiches: any[]): Promise<KanbanColumn[]> {
        const buckets: any[] = item.dateBuckets || [];
        const columns: KanbanColumn[] = buckets.map((bucket) => ({
            name: bucket.name,
            color: bucket.color ? crmColor(bucket.color) : undefined,
            cards: []
        }));
        for (const fiche of fiches) {
            const card = await this.extractCard(item, fiche);
            for (let i = 0; i < buckets.length; i++) {
                if (this.bucketMatches(buckets[i], card.date)) {
                    columns[i].cards.push(card);
                    break;
                }
            }
        }
        return columns;
    }

    private bucketMatches(bucket: any, date: Date | null): boolean {
        if (bucket.undated) {
            return date === null;
        }
        if (date === null) {
            return false;
        }
        const key = dateKey(date);
        if (bucket.from !== undefined && bucket.from !== null) {
            const from = resolveDateBoundary(bucket.from);
            if (!from || key < dateKey(from)) {
                return false;
            }
        }
        if (bucket.to !== undefined && bucket.to !== null) {
            const to = resolveDateBoundary(bucket.to);
            if (!to || key > dateKey(to)) {
                return false;
            }
        }
        return true;
    }

    /** Définition de propriété de la première fiche qui en expose une */
    private firstPropertyDef(fiches: any[], propertyName: string): any | null {
        for (const fiche of fiches) {
            if (typeof fiche?.getProperty === 'function') {
                const def = fiche.getProperty(propertyName);
                if (def) {
                    return def;
                }
            }
        }
        return null;
    }

    /** Carte d'une fiche : titre/sous-titre/badge via resolvePropertyValue */
    private async extractCard(item: any, fiche: any): Promise<KanbanCard> {
        const cardConfig = item.card || {};
        const titleProp = cardConfig.title || '_fileName';
        const title = titleProp === '_fileName'
            ? (fiche.getName?.() ?? '')
            : linkText(await resolvePropertyValue(fiche, titleProp)) || fiche.getName?.() || '';

        let subtitle: string | undefined;
        if (cardConfig.subtitle) {
            const raw = await resolvePropertyValue(fiche, cardConfig.subtitle);
            if (raw !== null && raw !== undefined && raw !== '') {
                subtitle = linkText(raw);
            }
        }

        let badge: string | undefined;
        let badgeColorClass: string | undefined;
        if (cardConfig.badge) {
            const raw = await resolvePropertyValue(fiche, cardConfig.badge);
            if (raw !== null && raw !== undefined && raw !== '') {
                badge = linkText(raw);
                const def = typeof fiche?.getProperty === 'function'
                    ? fiche.getProperty(cardConfig.badge)
                    : null;
                const option = def?.options?.find((opt: any) => opt.name === badge);
                if (option?.color) {
                    badgeColorClass = 'crm-kanban-badge-' + option.color;
                }
            }
        }

        const dateProperty = item.dateProperty || 'date';
        const rawDate = dateProperty
            ? await resolvePropertyValue(fiche, dateProperty)
            : null;

        return {
            title,
            subtitle,
            badge,
            badgeColorClass,
            date: parseAgendaDate(rawDate),
            filePath: fiche.getPath?.()
        };
    }

    // ------------------------------------------------------------------
    // Rendu
    // ------------------------------------------------------------------

    private renderColumn(item: any, column: KanbanColumn): HTMLElement {
        const col = document.createElement('div');
        col.classList.add('crm-kanban-column');

        const head = document.createElement('div');
        head.classList.add('crm-kanban-column-head');
        if (column.color) {
            head.style.setProperty('--crm-kanban-color', column.color);
        }
        const name = document.createElement('span');
        name.classList.add('crm-kanban-column-head-name');
        name.textContent = column.name;
        const count = document.createElement('span');
        count.classList.add('crm-kanban-column-count');
        count.textContent = String(column.cards.length);
        head.append(name, count);
        col.appendChild(head);

        // Tri : date croissante, sans date en dernier (puis par titre)
        column.cards.sort((a, b) => {
            if (a.date && b.date) {
                return a.date.getTime() - b.date.getTime();
            }
            if (a.date) return -1;
            if (b.date) return 1;
            return a.title.localeCompare(b.title);
        });

        const maxCards = item.maxCards;
        const shown = maxCards ? column.cards.slice(0, maxCards) : column.cards;
        for (const card of shown) {
            col.appendChild(this.renderCard(card));
        }
        const remaining = column.cards.length - shown.length;
        if (remaining > 0) {
            const more = document.createElement('div');
            more.classList.add('crm-kanban-more');
            more.textContent = `+${remaining} de plus`;
            col.appendChild(more);
        }
        return col;
    }

    private renderCard(card: KanbanCard): HTMLElement {
        const el = document.createElement('div');
        el.classList.add('crm-kanban-card');
        if (card.color) {
            el.style.setProperty('--crm-kanban-color', card.color);
        }

        const title = document.createElement('div');
        title.classList.add('crm-kanban-card-title');
        title.textContent = card.title;
        el.appendChild(title);

        if (card.subtitle) {
            const subtitle = document.createElement('div');
            subtitle.classList.add('crm-kanban-card-subtitle');
            subtitle.textContent = card.subtitle;
            el.appendChild(subtitle);
        }

        if (card.badge) {
            const badge = document.createElement('span');
            badge.classList.add('crm-kanban-badge');
            if (card.badgeColorClass) {
                badge.classList.add(card.badgeColorClass);
            }
            badge.textContent = card.badge;
            el.appendChild(badge);
        }

        if (card.filePath) {
            el.classList.add('crm-kanban-card-clickable');
            el.onclick = async (e: MouseEvent) => {
                e.stopPropagation();
                const newTab = e.ctrlKey || e.metaKey || e.button === 1;
                await this.app.open(card.filePath!, newTab);
            };
        }

        return el;
    }
}
