import { IApp } from '../interfaces/IApp';

/**
 * AgendaDisplay : widget agenda multi-vues (mois / semaine / liste).
 *
 * Les événements sont soit les fiches elles-mêmes (dateProperty lu sur
 * la fiche), soit les ENTRÉES d'une ObjectProperty de chaque fiche
 * (source.property, ex : animations d'une Action — une entrée = un
 * événement). Le titre vient de la fiche (_fileName) ou d'une propriété,
 * la couleur d'une option SelectProperty, l'icône de la définition de la
 * sous-propriété.
 *
 * Navigation ‹ Aujourd'hui › et sélecteur de vue : re-rendu LOCAL, les
 * fiches ne sont résolues qu'une fois. Le choix de vue persiste en
 * localStorage. Le premier jour de la semaine suit la locale Obsidian
 * (moment.localeData, fallback Intl).
 */

export interface AgendaEvent {
    date: Date | null;
    dateKey: string | null; // 'YYYY-MM-DD' (clé locale)
    title: string;
    color?: string;
    icon?: string;
    filePath?: string;
}

const VIEW_STORAGE_KEY = 'crm-agenda-view';
const ALL_VIEWS = ['month', 'week', 'list'] as const;
type AgendaView = typeof ALL_VIEWS[number];

/** Couleurs nommées d'Obsidian → variables CSS du thème */
const OBSIDIAN_COLORS = new Set([
    'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple',
    'pink', 'black', 'white'
]);

function crmColor(color: string): string {
    return OBSIDIAN_COLORS.has(color) ? `var(--color-${color})` : color;
}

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

/** Clé locale YYYY-MM-DD */
function dateKey(date: Date): string {
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${mm}-${dd}`;
}

/** Premier jour de la semaine : locale Obsidian (moment), fallback Intl, défaut lundi */
export function getFirstDayOfWeek(): number {
    try {
        const moment = (globalThis as any).moment;
        if (moment?.localeData) {
            const first = moment.localeData()?.firstDayOfWeek?.();
            if (typeof first === 'number') {
                return first;
            }
        }
    } catch {
        // Noop
    }
    try {
        const locale = (globalThis as any).moment?.locale?.()
            || (typeof navigator !== 'undefined' ? navigator.language : null);
        if (locale) {
            const weekInfo = (new (Intl as any).Locale(locale)).weekInfo;
            if (weekInfo?.firstDay != null) {
                return weekInfo.firstDay;
            }
        }
    } catch {
        // Noop
    }
    return 1;
}

/** Locale d'affichage : locale Obsidian (moment), fallback navigateur */
function agendaLocale(): string {
    const moment = (globalThis as any).moment;
    return moment?.locale?.() || (typeof navigator !== 'undefined' ? navigator.language : 'fr-FR');
}

/** Texte d'un lien [[cible|alias]] → alias sinon cible */
function linkText(value: any): string {
    const str = value === null || value === undefined ? '' : String(value).trim();
    const m = str.match(/^\[\[(.*?)(?:\|([^]]+))?\]\]$/);
    if (m) {
        return (m[2] ?? m[1]).trim();
    }
    return str;
}

export class AgendaDisplay {
    private app: IApp;
    private resolveFiles: (source: any, currentInstance?: any) => Promise<any[]>;

    private item: any;
    private events: AgendaEvent[] = [];
    private view: AgendaView = 'month';
    private currentDate = new Date();
    private container!: HTMLElement;
    private body!: HTMLElement;

    constructor(
        app: IApp,
        resolveFiles: (source: any, currentInstance?: any) => Promise<any[]>
    ) {
        this.app = app;
        this.resolveFiles = resolveFiles;
    }

    /**
     * Résout les fiches de la source UNE FOIS, extrait les événements,
     * puis rend la vue initiale. La navigation et le sélecteur de vue
     * ne re-résolvent jamais : ils re-rendent localement.
     */
    async render(item: any, currentInstance?: any): Promise<HTMLElement> {
        this.item = item;
        const fiches = await this.resolveFiles(item.source, currentInstance);
        this.events = await this.extractEvents(item, fiches);

        const views = this.views();
        const stored = this.readStoredView();
        this.view = (stored && views.includes(stored))
            ? stored
            : (item.defaultView && views.includes(item.defaultView) ? item.defaultView : views[0]);
        this.currentDate = new Date();

        this.container = document.createElement('div');
        this.container.classList.add('crm-agenda-container');

        this.renderHeader();
        this.body = document.createElement('div');
        this.body.classList.add('crm-agenda-body');
        this.container.appendChild(this.body);
        this.renderBody();

        return this.container;
    }

    // ------------------------------------------------------------------
    // Extraction des événements
    // ------------------------------------------------------------------

    private async extractEvents(item: any, fiches: any[]): Promise<AgendaEvent[]> {
        const dateProperty = item.dateProperty || 'date';
        const events: AgendaEvent[] = [];

        for (const fiche of fiches) {
            if (item.source.property) {
                // Mode entrées : une entrée ObjectProperty = un événement
                let entries = await fiche.getPropertyValue?.(item.source.property);
                if (typeof entries === 'string') {
                    try {
                        entries = JSON.parse(entries);
                    } catch {
                        entries = [];
                    }
                }
                if (!Array.isArray(entries)) {
                    continue;
                }
                const objectDef = fiche.getProperty?.(item.source.property);
                for (const entry of entries) {
                    if (!entry || typeof entry !== 'object') {
                        continue;
                    }
                    const date = parseAgendaDate(entry[dateProperty]);
                    events.push({
                        date,
                        dateKey: date ? dateKey(date) : null,
                        title: await this.eventTitle(item, fiche, entry),
                        color: await this.eventColor(item, objectDef, fiche, entry, null),
                        icon: this.eventIcon(item, objectDef),
                        filePath: fiche.getPath?.()
                    });
                }
            } else {
                // Mode fiches : la fiche est l'événement
                const rawDate = await fiche.getPropertyValue?.(dateProperty);
                const colorValue = item.event?.color
                    ? await fiche.getPropertyValue?.(item.event.color)
                    : undefined;
                const date = parseAgendaDate(rawDate);
                events.push({
                    date,
                    dateKey: date ? dateKey(date) : null,
                    title: await this.eventTitle(item, fiche, fiche),
                    color: await this.eventColor(item, null, fiche, fiche, colorValue),
                    icon: this.eventIcon(item, null, fiche),
                    filePath: fiche.getPath?.()
                });
            }
        }

        return events;
    }

    /**
     * Titre de l'événement : '_fileName' (défaut) = nom de la fiche ;
     * un nom de propriété = sa valeur sur l'entrée (mode entrées) puis
     * sur la fiche (getPropertyValue : métadonnée ou FormulaProperty —
     * ex : "nom", nom de fichier épuré du préfixe généré).
     */
    private async eventTitle(item: any, fiche: any, source: any): Promise<string> {
        const configured = item.event?.title || '_fileName';
        if (configured === '_fileName') {
            return fiche.getName?.() ?? '';
        }
        const entryValue = source?.[configured];
        if (entryValue !== undefined && entryValue !== null && entryValue !== '') {
            return linkText(entryValue);
        }
        const ficheValue = await fiche.getPropertyValue?.(configured);
        if (ficheValue !== null && ficheValue !== undefined && ficheValue !== '') {
            return linkText(ficheValue);
        }
        // Computed properties (FormulaProperty...) never live in metadata:
        // resolve them via property.read(fiche), like table columns do.
        const property = typeof fiche.getProperty === 'function' ? fiche.getProperty(configured) : null;
        if (property && typeof property.read === 'function') {
            try {
                const derived = await property.read(fiche);
                if (derived !== null && derived !== undefined && derived !== '') {
                    return linkText(derived);
                }
            } catch (error) {
                console.warn('[CRM] AgendaDisplay: failed to read property "' + configured + '" for title', error);
            }
        }
        return fiche.getName?.() ?? '';
    }

    /**
     * Couleur : option SelectProperty correspondant à la valeur.
     * Mode entrées : options de la sous-propriété de l'ObjectProperty ;
     * mode fiches : options de la propriété de la fiche.
     * Préfixe "parent." (mode entrées) : la propriété est lue sur la
     * FICHE parente (ex : parent.etat = état de l'Action, coloré par
     * les options de l'état de l'Action, pas de l'entrée d'animation).
     */
    private async eventColor(item: any, objectDef: any, fiche: any, values: any, rawValue: any): Promise<string | undefined> {
        const colorProperty = item.event?.color;
        if (!colorProperty) {
            return undefined;
        }
        if (colorProperty.startsWith('parent.')) {
            const prop = colorProperty.slice('parent.'.length);
            let value = await fiche?.getPropertyValue?.(prop);
            if (value === null || value === undefined || value === '') {
                // Computed properties never live in metadata (formulas)
                const property = typeof fiche?.getProperty === 'function' ? fiche.getProperty(prop) : null;
                if (property && typeof property.read === 'function') {
                    try {
                        value = await property.read(fiche);
                    } catch {
                        value = null;
                    }
                }
            }
            if (value === null || value === undefined || value === '') {
                return undefined;
            }
            const def = typeof fiche?.getProperty === 'function' ? fiche.getProperty(prop) : null;
            const option = def?.options?.find((opt: any) => opt.name === value);
            return option?.color ? crmColor(option.color) : undefined;
        }
        const value = values?.[colorProperty] ?? rawValue;
        if (value === undefined || value === null || value === '') {
            return undefined;
        }
        const def = objectDef
            ? objectDef.properties?.[colorProperty]
            : (typeof values.getProperty === 'function' ? values.getProperty(colorProperty) : null);
        const option = def?.options?.find((opt: any) => opt.name === value);
        return option?.color ? crmColor(option.color) : undefined;
    }

    /**
     * Icône : attribut icon de la définition de propriété configurée.
     */
    private eventIcon(item: any, objectDef: any, fiche?: any): string | undefined {
        const iconProperty = item.event?.icon;
        if (!iconProperty) {
            return undefined;
        }
        if (objectDef) {
            return objectDef.properties?.[iconProperty]?.icon;
        }
        return fiche?.getProperty?.(iconProperty)?.icon;
    }

    // ------------------------------------------------------------------
    // Structure
    // ------------------------------------------------------------------

    private views(): AgendaView[] {
        const configured = this.item.views;
        if (Array.isArray(configured) && configured.length > 0) {
            return configured.filter(v => ALL_VIEWS.includes(v));
        }
        return [...ALL_VIEWS];
    }

    private readStoredView(): AgendaView | null {
        try {
            return localStorage.getItem(VIEW_STORAGE_KEY) as AgendaView | null;
        } catch {
            return null;
        }
    }

    private renderHeader() {
        const header = document.createElement('div');
        header.classList.add('crm-agenda-header');

        const titleBlock = document.createElement('div');
        titleBlock.classList.add('crm-agenda-title-block');
        if (this.item.title) {
            const title = document.createElement('span');
            title.classList.add('crm-agenda-title');
            title.textContent = this.item.title;
            titleBlock.appendChild(title);
        }
        const monthName = document.createElement('span');
        monthName.classList.add('crm-agenda-title-month');
        titleBlock.appendChild(monthName);
        header.appendChild(titleBlock);

        const nav = document.createElement('div');
        nav.classList.add('crm-agenda-nav');
        const prev = document.createElement('button');
        prev.classList.add('crm-agenda-prev');
        prev.textContent = '‹';
        prev.onclick = () => this.navigate(-1);
        const today = document.createElement('button');
        today.classList.add('crm-agenda-today');
        today.textContent = "Aujourd'hui";
        today.onclick = () => {
            this.currentDate = new Date();
            this.renderBody();
        };
        const next = document.createElement('button');
        next.classList.add('crm-agenda-next');
        next.textContent = '›';
        next.onclick = () => this.navigate(1);
        nav.append(prev, today, next);
        header.appendChild(nav);

        if (this.views().length > 1) {
            const viewBar = document.createElement('div');
            viewBar.classList.add('crm-agenda-views');
            for (const view of this.views()) {
                const btn = document.createElement('button');
                btn.classList.add('crm-agenda-view');
                btn.dataset.view = view;
                btn.textContent = this.viewLabel(view);
                if (view === this.view) {
                    btn.classList.add('crm-agenda-view-active');
                }
                btn.onclick = () => this.switchView(view);
                viewBar.appendChild(btn);
            }
            header.appendChild(viewBar);
        }

        this.container.appendChild(header);
    }

    private viewLabel(view: AgendaView): string {
        switch (view) {
            case 'month': return 'Mois';
            case 'week': return 'Semaine';
            case 'list': return 'Liste';
        }
    }

    private switchView(view: AgendaView) {
        this.view = view;
        try {
            localStorage.setItem(VIEW_STORAGE_KEY, view);
        } catch {
            // Noop
        }
        const buttons = this.container.querySelectorAll('.crm-agenda-view');
        buttons.forEach(btn => {
            btn.classList.toggle('crm-agenda-view-active', (btn as HTMLElement).dataset.view === view);
        });
        this.renderBody();
    }

    private navigate(direction: number) {
        if (this.view === 'month') {
            this.currentDate = new Date(
                this.currentDate.getFullYear(),
                this.currentDate.getMonth() + direction,
                1
            );
        } else if (this.view === 'week') {
            this.currentDate = new Date(
                this.currentDate.getFullYear(),
                this.currentDate.getMonth(),
                this.currentDate.getDate() + direction * 7
            );
        }
        this.renderBody();
    }

    private renderBody() {
        // Titre du bloc : nom du mois (mois/semaine) ou rien (liste)
        const monthName = this.container.querySelector('.crm-agenda-title-month');
        if (monthName) {
            monthName.textContent = this.view === 'list'
                ? ''
                : new Intl.DateTimeFormat(agendaLocale(), {
                    month: 'long',
                    year: 'numeric'
                }).format(this.view === 'week'
                    ? this.weekStart(this.currentDate)
                    : this.currentDate);
        }

        this.body.innerHTML = '';
        if (this.view === 'month') {
            this.body.appendChild(this.renderMonth());
        } else if (this.view === 'week') {
            this.body.appendChild(this.renderWeek());
        } else {
            this.body.appendChild(this.renderList());
        }
    }

    private eventsByDate(): Map<string, AgendaEvent[]> {
        const map = new Map<string, AgendaEvent[]>();
        for (const event of this.events) {
            if (!event.dateKey) {
                continue;
            }
            const list = map.get(event.dateKey) || [];
            list.push(event);
            map.set(event.dateKey, list);
        }
        return map;
    }

    // ------------------------------------------------------------------
    // Vue mois
    // ------------------------------------------------------------------

    private renderMonth(): HTMLElement {
        const grid = document.createElement('div');
        grid.classList.add('crm-agenda-month-grid');

        // En-tête des jours (lun., mar., ...) à partir du premier jour
        const locale = agendaLocale();
        const first = getFirstDayOfWeek();
        const headRow = document.createElement('div');
        headRow.classList.add('crm-agenda-weekdays');
        for (let i = 0; i < 7; i++) {
            const label = document.createElement('div');
            // Le 5 janvier 2026 est un lundi : jour réel de la colonne
            const columnDay = new Date(2026, 0, 5 + ((first + i) % 7));
            label.textContent = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(columnDay);
            headRow.appendChild(label);
        }
        grid.appendChild(headRow);

        const year = this.currentDate.getFullYear();
        const month = this.currentDate.getMonth();
        const firstOfMonth = new Date(year, month, 1);
        const offset = (firstOfMonth.getDay() - first + 7) % 7;
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const weeks = Math.ceil((offset + daysInMonth) / 7);
        const start = new Date(year, month, 1 - offset);

        const byDate = this.eventsByDate();
        const todayKey = dateKey(new Date());
        const maxPerDay = this.item.maxEventsPerDay ?? 4;

        for (let w = 0; w < weeks; w++) {
            const week = document.createElement('div');
            week.classList.add('crm-agenda-week');
            for (let d = 0; d < 7; d++) {
                const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
                const key = dateKey(day);
                const cell = document.createElement('div');
                cell.classList.add('crm-agenda-day');
                cell.dataset.date = key;
                if (day.getMonth() !== month) {
                    cell.classList.add('crm-agenda-day-out');
                }
                if (key === todayKey) {
                    cell.classList.add('crm-agenda-today');
                }

                const number = document.createElement('div');
                number.classList.add('crm-agenda-day-number');
                number.textContent = String(day.getDate());
                cell.appendChild(number);

                const dayEvents = byDate.get(key) || [];
                const shown = dayEvents.slice(0, maxPerDay);
                for (const event of shown) {
                    cell.appendChild(this.renderEventChip(event));
                }
                const remaining = dayEvents.length - shown.length;
                if (remaining > 0) {
                    const more = document.createElement('div');
                    more.classList.add('crm-agenda-more');
                    more.textContent = `+${remaining} de plus`;
                    more.onclick = () => {
                        this.currentDate = new Date(day);
                        this.switchView('week');
                    };
                    cell.appendChild(more);
                }
                week.appendChild(cell);
            }
            grid.appendChild(week);
        }

        return grid;
    }

    // ------------------------------------------------------------------
    // Vue semaine
    // ------------------------------------------------------------------

    private weekStart(date: Date): Date {
        const first = getFirstDayOfWeek();
        const offset = (date.getDay() - first + 7) % 7;
        return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset);
    }

    private renderWeek(): HTMLElement {
        const view = document.createElement('div');
        view.classList.add('crm-agenda-week-grid');

        const byDate = this.eventsByDate();
        const start = this.weekStart(this.currentDate);

        for (let d = 0; d < 7; d++) {
            const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d);
            const key = dateKey(day);
            const column = document.createElement('div');
            column.classList.add('crm-agenda-day-column');
            column.dataset.date = key;
            if (key === dateKey(new Date())) {
                column.classList.add('crm-agenda-today');
            }

            const head = document.createElement('div');
            head.classList.add('crm-agenda-day-column-head');
            head.textContent = new Intl.DateTimeFormat(agendaLocale(), {
                weekday: 'long',
                day: 'numeric',
                month: 'short'
            }).format(day);
            column.appendChild(head);

            for (const event of byDate.get(key) || []) {
                column.appendChild(this.renderEventChip(event));
            }
            view.appendChild(column);
        }

        return view;
    }

    // ------------------------------------------------------------------
    // Vue liste
    // ------------------------------------------------------------------

    private renderList(): HTMLElement {
        const list = document.createElement('div');
        list.classList.add('crm-agenda-list');

        const locale = agendaLocale();
        const dated = this.events
            .filter(e => e.date)
            .sort((a, b) => a.date!.getTime() - b.date!.getTime());
        const undated = this.events.filter(e => !e.date);

        let currentKey = '';
        for (const event of dated) {
            if (event.dateKey !== currentKey) {
                currentKey = event.dateKey!;
                const group = document.createElement('div');
                group.classList.add('crm-agenda-day-group');
                const header = document.createElement('div');
                header.classList.add('crm-agenda-day-header');
                header.textContent = new Intl.DateTimeFormat(locale, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                }).format(event.date!);
                group.appendChild(header);
                list.appendChild(group);
            }
            list.lastElementChild!.appendChild(this.renderEventChip(event, true));
        }

        if (undated.length > 0 && (this.item.listUndated ?? true)) {
            const section = document.createElement('div');
            section.classList.add('crm-agenda-undated');
            const header = document.createElement('div');
            header.classList.add('crm-agenda-day-header');
            header.textContent = 'À planifier';
            section.appendChild(header);
            for (const event of undated) {
                section.appendChild(this.renderEventChip(event, true));
            }
            list.appendChild(section);
        }

        return list;
    }

    // ------------------------------------------------------------------
    // Pastille événement
    // ------------------------------------------------------------------

    private renderEventChip(event: AgendaEvent, detailed = false): HTMLElement {
        const chip = document.createElement('div');
        chip.classList.add('crm-agenda-event');
        if (event.color) {
            chip.style.setProperty('--crm-agenda-color', event.color);
        }
        if (event.icon && this.app.setIcon) {
            const icon = document.createElement('span');
            icon.classList.add('crm-agenda-event-icon');
            this.app.setIcon(icon, event.icon);
            chip.appendChild(icon);
        }
        const label = document.createElement('span');
        label.classList.add('crm-agenda-event-title');
        label.textContent = event.title;
        chip.appendChild(label);

        if (event.filePath) {
            chip.classList.add('crm-agenda-event-clickable');
            chip.onclick = async (e: MouseEvent) => {
                e.stopPropagation();
                const newTab = e.ctrlKey || e.metaKey || e.button === 1;
                await this.app.open(event.filePath!, newTab);
            };
        }

        return chip;
    }
}
