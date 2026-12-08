/**
 * TimelineDisplay : fusionne en une seule table chronologique
 *
 * - le journal local : les entrées de l'ObjectProperty du fichier courant
 *   (item.property), toujours éditables — mêmes cellules (fillDisplay +
 *   updateObject) et boutons (ajout/suppression) que le rendu standard
 *   "table" de l'ObjectProperty
 * - des sources ObjectProperty d'autres fiches (item.sources avec
 *   `property`) : une ligne par entrée, éditable avec write-back chez la
 *   fiche d'origine (updateObject/removeProperty/addProperty de SA
 *   définition, update = updatePropertyValue de SA fiche)
 * - des sources de fiches dérivées (item.sources sans `property`) : une
 *   ligne par fiche, en lecture seule — les données sont dérivées de leurs
 *   fichiers sources, jamais copiées, donc toujours synchrones
 *
 * Colonnes : déclarées dans item.columns (avec renommage via title), ou
 * par défaut toutes les sous-propriétés de l'ObjectProperty locale.
 * Pseudo-colonnes : _source (origine de la ligne : label de la source ou
 * lien vers la fiche d'origine) et _name (lien vers la fiche, pour les
 * lignes dérivées).
 *
 * Tri : desc (plus récent en premier) par défaut, asc configurable ; les
 * entrées sans date restent en fin de timeline.
 */

export interface TimelineSourceConfig {
    /** Classe des fiches à résoudre ; absent = fichier courant */
    class?: string;
    smartFilter?: 'all' | 'children' | 'parent' | 'siblings' | 'roots';
    conditions?: any[];
    groups?: any[];
    /**
     * ObjectProperty de chaque fiche résolue : une ligne par entrée,
     * éditable avec write-back chez la fiche. Absent : les fiches
     * elles-mêmes sont les lignes, en lecture seule.
     */
    property?: string;
    /** Libellé de la colonne _source pour les lignes de cette source */
    label?: string;
    /** Propriété de la fiche portant la date de tri (défaut : sortProperty de l'item) */
    dateProperty?: string;
    /** Colonne où afficher un lien vers la fiche (lignes dérivées) */
    nameColumn?: string;
    /**
     * Colonnes lues ailleurs que sur la fiche dérivée : colonne de la
     * timeline -> propriété de la fiche (ex: interlocuteur: commercial)
     */
    mapping?: Record<string, string>;
    /** Valeurs fixes pour les colonnes absentes d'une ligne (lignes dérivées) */
    defaults?: Record<string, any>;
    /** Classe CSS des lignes de la source (défaut : timeline-derived-row) */
    rowClass?: string;
}

export interface TimelineColumnConfig {
    /** Sous-propriété à afficher, ou pseudo-colonne _source / _name */
    property: string;
    /** Titre de colonne (renommage) ; défaut : titre de la sous-propriété */
    title?: string;
}

export interface TimelineItem {
    type: 'timeline';
    title?: string;
    /** ObjectProperty du fichier courant : le journal local, toujours éditable */
    property: string;
    /** Libellé de la colonne _source pour les lignes locales */
    label?: string;
    /** Sens du tri chronologique : desc (défaut) ou asc */
    sort?: 'asc' | 'desc';
    /** Sous-propriété portant la chronologie (défaut : "date") */
    sortProperty?: string;
    /** Colonnes affichées ; défaut : toutes les sous-propriétés du journal local */
    columns?: TimelineColumnConfig[];
    /** Sources additionnelles fusionnées dans la timeline */
    sources?: TimelineSourceConfig[];
}

interface TimelineRow {
    date: string | null;
    /**
     * Priorité à date égale : 0 = lignes de la cible du dernier ajout
     * (ou du journal local par défaut), 1 = autres. Le nouvel élément
     * ajouté reste en haut même si des entrées existent à la même date.
     */
    rank: number;
    element: HTMLTableRowElement;
}

/** Cible du bouton + : où écrire un nouvel élément de suivi */
interface EditableTarget {
    label: string;
    /** Fiche propriétaire du journal ciblé ; absent = journal local */
    fiche?: any;
    add: () => Promise<void>;
}

export class TimelineDisplay {
    constructor(
        private objectProperty: any,
        private vault: any,
        private context: any,
        private resolveSource: (source: any, currentInstance?: any) => Promise<any[]>
    ) {}

    /**
     * Construit la table fusionnée.
     * @param item           Configuration du timeline item
     * @param values         Entrées actuelles de l'ObjectProperty locale
     * @param update         Callback d'écriture de la propriété locale
     * @param priorityFiche  Fiche ciblée par le dernier ajout : ses lignes
     *                       passent en premier à date égale (absent = journal
     *                       local prioritaire, ordre par défaut)
     */
    async render(
        item: TimelineItem,
        values: any[],
        update: (value: any) => Promise<void>,
        priorityFiche?: any
    ): Promise<HTMLElement> {
        const localSubProperties: any[] = Object.values(this.objectProperty.properties ?? {});
        const columns: TimelineColumnConfig[] = (item.columns && item.columns.length)
            ? item.columns
            : localSubProperties.map((p) => ({ property: p.name, title: p.title || p.name }));
        const sortProperty = item.sortProperty ?? 'date';
        const sources = item.sources ?? [];

        const container = document.createElement('div');
        container.classList.add('metadata-timeline-container');

        const tableWrapper = document.createElement('div');
        tableWrapper.style.position = 'relative';
        container.appendChild(tableWrapper);

        const table = document.createElement('table');
        table.classList.add('metadata-object-table');
        tableWrapper.appendChild(table);

        // En-tête : les colonnes déclarées (ou toutes les sous-propriétés)
        const headerRow = document.createElement('tr');
        for (const col of columns) {
            const th = document.createElement('th');
            const def = this.objectProperty.properties?.[col.property];
            th.textContent = col.title ?? def?.title ?? col.property;
            headerRow.appendChild(th);
        }
        headerRow.appendChild(document.createElement('th'));
        table.appendChild(headerRow);

        const rows: TimelineRow[] = [];
        const targets: EditableTarget[] = [];

        // 1. Journal local (fichier courant) : lignes éditables, suppression
        //    et édition identiques au rendu "table" de l'ObjectProperty
        const localRank = priorityFiche == null ? 0 : 1;
        (values ?? []).forEach((entry: any, index: number) => {
            rows.push({
                date: entry?.[sortProperty] ?? null,
                rank: localRank,
                element: this.buildPropertyRow(entry, index, values, update, columns, {
                    def: this.objectProperty,
                    parentFiche: null,
                    sourceLabel: item.label ?? '',
                    onWrite: () => this.rerender(item, update, container)
                })
            });
        });
        targets.push({
            label: item.label ?? this.context?.getName?.() ?? 'Ce fichier',
            add: async () => {
                await this.objectProperty.addProperty(values, update, undefined as any);
                await this.rerender(item, update, container);
            }
        });

        // 2. Sources additionnelles
        for (const source of sources) {
            const fiches = source.class
                ? await this.resolveSource(
                    { class: source.class, smartFilter: source.smartFilter, conditions: source.conditions, groups: source.groups },
                    this.context
                )
                : [this.context];
            if (source.property) {
                // Entrées d'ObjectProperty d'autres fiches : éditables, write-back
                for (const fiche of fiches) {
                    const def = fiche.getProperty?.(source.property) ?? this.objectProperty;
                    let theirValues = await fiche.getPropertyValue?.(source.property);
                    if (typeof theirValues === 'string') {
                        try { theirValues = JSON.parse(theirValues); } catch { theirValues = []; }
                    }
                    if (!Array.isArray(theirValues)) { theirValues = []; }
                    const theirUpdate = async (newValues: any) => {
                        await fiche.updatePropertyValue?.(source.property!, newValues);
                    };
                    targets.push({
                        label: fiche.getName?.() ?? '',
                        fiche,
                        add: async () => {
                            await def.addProperty(theirValues, theirUpdate, undefined as any);
                            // Priorité à la fiche ciblée : la nouvelle ligne
                            // reste en haut même à date égale
                            await this.rerender(item, update, container, fiche);
                        }
                    });
                    const sourceRank = fiche === priorityFiche ? 0 : 1;
                    (theirValues as any[]).forEach((entry: any, index: number) => {
                        rows.push({
                            date: entry?.[sortProperty] ?? null,
                            rank: sourceRank,
                            element: this.buildPropertyRow(entry, index, theirValues, theirUpdate, columns, {
                                def,
                                parentFiche: fiche,
                                sourceLabel: source.label ?? '',
                                onWrite: () => this.rerender(item, update, container)
                            })
                        });
                    });
                }
            } else {
                // Fiches dérivées : lecture seule
                for (const instance of fiches) {
                    rows.push(await this.buildInstanceRow(instance, source, columns, sortProperty));
                }
            }
        }

        // Bouton d'ajout : cible unique = ajout direct ; plusieurs cibles
        // éditables = menu de choix (Accueil, personnes...)
        const addButton = this.createAddButton(
            targets.length > 1
                ? () => this.toggleTargetMenu(targets, tableWrapper)
                : async () => {
                    try {
                        await targets[0].add();
                    } catch (err) {
                        console.error(`Timeline: échec d'ajout chez "${targets[0].label}"`, err);
                    }
                }
        );
        addButton.style.position = 'absolute';
        addButton.style.top = '0';
        addButton.style.right = '0';
        tableWrapper.appendChild(addButton);

        // Fusion chronologique : les entrées sans date restent en fin
        const asc = item.sort === 'asc';
        const compare = (a: TimelineRow, b: TimelineRow) => {
            if (a.date === null && b.date === null) { return a.rank - b.rank; }
            if (a.date === null) { return 1; }
            if (b.date === null) { return -1; }
            if (a.date === b.date) { return a.rank - b.rank; }
            return asc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
        };
        rows.sort(compare).forEach((row) => table.appendChild(row.element));

        return container;
    }

    /**
     * Re-render complet de la timeline après une écriture (ajout,
     * suppression) : les valeurs locales sont relues depuis le fichier
     * et toutes les sources re-résolues. Les méthodes d'écriture de
     * l'ObjectProperty (addProperty/removeProperty) ne reçoivent JAMAIS
     * le conteneur de la timeline : leur reloadObjects y rendrait le
     * mode d'affichage standard de la propriété à la place de la
     * timeline fusionnée.
     */
    private async rerender(item: TimelineItem, update: (value: any) => Promise<void>, container: HTMLElement, priorityFiche?: any): Promise<void> {
        try {
            let freshValues = await this.context.getPropertyValue?.(item.property);
            if (typeof freshValues === 'string') {
                try { freshValues = JSON.parse(freshValues); } catch { freshValues = []; }
            }
            if (!Array.isArray(freshValues)) { freshValues = []; }
            const fresh = await this.render(item, freshValues, update, priorityFiche);
            container.replaceWith(fresh);
        } catch (error) {
            console.error('Timeline : erreur au re-rendu après écriture', error);
        }
    }

    /**
     * Ligne d'entrées d'ObjectProperty (journal local ou d'une autre
     * fiche) : cellules via fillDisplay de la sous-propriété, update
     * branché sur le couple (values, update) de la fiche propriétaire.
     */
    private buildPropertyRow(
        entry: any,
        index: number,
        theirValues: any[],
        theirUpdate: (value: any) => Promise<void>,
        columns: TimelineColumnConfig[],
        opts: { def: any; parentFiche: any; sourceLabel: string; onWrite: () => Promise<void> }
    ): HTMLTableRowElement {
        const row = document.createElement('tr');
        for (const col of columns) {
            const td = document.createElement('td');
            if (col.property === '_source') {
                if (opts.parentFiche) {
                    td.appendChild(this.createFileLink(opts.parentFiche));
                } else {
                    td.textContent = opts.sourceLabel;
                }
            } else if (col.property === '_name') {
                // Vide pour les lignes de propriété : l'origine est dans _source
            } else {
                const subDef = opts.def?.properties?.[col.property]
                    ?? this.objectProperty.properties?.[col.property];
                if (subDef?.fillDisplay) {
                    td.appendChild(subDef.fillDisplay(
                        entry?.[col.property],
                        async (value: any) => await opts.def.updateObject(theirValues, theirUpdate, index, subDef, value)
                    ));
                } else {
                    td.textContent = entry?.[col.property] ?? '';
                }
            }
            row.appendChild(td);
        }
        const tdDelete = document.createElement('td');
        tdDelete.classList.add('metadata-object-delete-cell');
        // Bouton de suppression construit ici (mêmes icône/classes que
        // l'ObjectProperty) : removeProperty sans conteneur (pas de
        // reloadObjects dans la timeline), puis re-render complet
        const deleteButton = document.createElement('button');
        this.vault?.app?.setIcon?.(deleteButton, 'circle-minus');
        deleteButton.classList.add('metadata-delete-button');
        deleteButton.onclick = async () => {
            try {
                await opts.def.removeProperty(theirValues, theirUpdate, index, undefined as any);
            } catch (err) {
                console.error('Timeline : échec de suppression d\'une ligne', err);
                return;
            }
            await opts.onWrite();
        };
        tdDelete.appendChild(deleteButton);
        row.appendChild(tdDelete);
        return row;
    }

    /**
     * Lit la valeur d'une propriété sur une fiche dérivée. getPropertyValue
     * lit les métadonnées BRUTES : les propriétés dérivées
     * (RangeDateProperty derivedFrom, FormulaProperty...) n'y figurent
     * pas. Repli sur property.read pour obtenir la valeur calculée
     * (ex: date d'une Action dérivée de animations.date).
     */
    private async readInstanceValue(instance: any, propertyName: string): Promise<any> {
        let value: any;
        try {
            value = await instance.getPropertyValue?.(propertyName);
        } catch {
            value = undefined;
        }
        if (value == null) {
            const prop = instance.getProperty?.(propertyName);
            if (prop?.read) {
                try {
                    value = await prop.read(instance);
                } catch {
                    value = undefined;
                }
            }
        }
        return value;
    }

    /**
     * Ligne d'une fiche dérivée (source sans property) : lecture seule.
     * Valeurs lues via getPropertyValue (+ repli read pour les dérivées),
     * remappées via mapping, valeurs fixes via defaults, repli sur le
     * defaultValue de la sous-propriété locale (ex: defaultCommercial) ;
     * cellules rendues avec les widgets des sous-propriétés du journal
     * local (fillDisplay en mode statique) pour un visuel identique aux
     * suivis. _source : lien vers la fiche, texte = label sinon nom.
     */
    private async buildInstanceRow(
        instance: any,
        source: TimelineSourceConfig,
        columns: TimelineColumnConfig[],
        sortProperty: string
    ): Promise<TimelineRow> {
        const row = document.createElement('tr');
        row.classList.add(source.rowClass ?? 'timeline-derived-row');

        const date = (await this.readInstanceValue(instance, source.dateProperty ?? sortProperty)) ?? null;

        for (const col of columns) {
            const td = document.createElement('td');
            if (col.property === '_source') {
                // Lien vers la fiche dérivée (cohérent avec les sources
                // ObjectProperty, où _source pointe vers la fiche)
                const link = this.createFileLink(instance);
                if (source.label) { link.textContent = source.label; }
                td.appendChild(link);
            } else if (col.property === '_name') {
                td.appendChild(this.createFileLink(instance));
            } else {
                const readProperty = source.mapping?.[col.property] ?? col.property;
                const value = await this.readInstanceValue(instance, readProperty);
                const subDef = this.objectProperty.properties?.[col.property];
                let display = value ?? source.defaults?.[col.property];
                if (display == null && subDef?.getDefaultValue) {
                    // Repli sur le defaultValue de la sous-propriété
                    // (defaultCommercial, defaultAnimateur...)
                    display = subDef.getDefaultValue();
                }
                if (display == null) { display = ''; }
                if (display === '' && col.property !== source.nameColumn) {
                    // Valeur vide sur une ligne en lecture seule : cellule
                    // nue, pas de widget (input vide, icône orpheline)
                } else if (col.property === source.nameColumn) {
                    // Colonne dédiée au lien vers la fiche : texte = valeur
                    // résolue si présente, sinon nom de la fiche
                    const link = this.createFileLink(instance);
                    if (display !== '') { link.textContent = this.formatLinkText(display); }
                    td.appendChild(link);
                } else if (subDef?.fillDisplay) {
                    // Lecture seule : mêmes widgets que les suivis, update
                    // no-op, flag static posé le temps du rendu
                    const wasStatic = subDef.static;
                    subDef.static = true;
                    try {
                        td.appendChild(subDef.fillDisplay(display, async () => {}));
                    } finally {
                        subDef.static = wasStatic;
                    }
                } else {
                    td.textContent = this.formatLinkText(display);
                }
            }
            row.appendChild(td);
        }

        // Cellule suppression vide : une ligne dérivée ne se supprime pas
        row.appendChild(document.createElement('td'));
        return { date: date == null ? null : String(date), rank: 1, element: row };
    }

    /**
     * Nettoie une valeur pour affichage en texte brut : les valeurs
     * FileProperty sont stockées en liens wiki ([[fiche]] ou
     * [[fiche|alias]]) — on affiche le nom (ou l'alias) sans crochets.
     */
    private formatLinkText(value: any): string {
        if (value == null) { return ''; }
        if (typeof value !== 'string') { return String(value); }
        const match = value.match(/\[\[([^\]]+)\]\]/);
        if (match?.[1]) {
            const inner = match[1];
            return inner.includes('|') ? inner.split('|').pop()! : inner;
        }
        return value;
    }

    /**
     * Bouton + (même icône et classes que celui de l'ObjectProperty) :
     * ajout direct à cible unique, ou menu de choix des cibles.
     */
    private createAddButton(onClick: () => void | Promise<void>): HTMLButtonElement {
        const addButton = document.createElement('button');
        this.vault?.app?.setIcon?.(addButton, 'circle-plus');
        addButton.classList.add('metadata-add-button');
        addButton.onclick = () => { onClick(); };
        return addButton;
    }

    /**
     * Ouvre (ou referme) le menu « qui avez-vous contacté ? » quand
     * plusieurs cibles éditables existent ; le choix déclenche l'ajout
     * chez la cible (journal local ou fiche d'une source).
     */
    private toggleTargetMenu(targets: EditableTarget[], wrapper: HTMLElement): void {
        const existing = wrapper.querySelector('.timeline-add-target-menu');
        if (existing) { existing.remove(); return; }
        const menu = document.createElement('div');
        menu.classList.add('timeline-add-target-menu');
        for (const target of targets) {
            const option = document.createElement('button');
            option.classList.add('timeline-add-target');
            option.textContent = target.label;
            option.onclick = async (e) => {
                e.stopPropagation();
                menu.remove();
                try {
                    await target.add();
                } catch (err) {
                    // L'échec d'une cible (fiche introuvable, addProperty
                    // qui plante) ne doit pas rester invisible
                    console.error(`Timeline: échec d'ajout chez "${target.label}"`, err);
                }
            };
            menu.appendChild(option);
        }
        wrapper.appendChild(menu);
    }

    /**
     * Lien cliquable vers le fichier d'une instance dérivée (même mécanique
     * que la colonne _fileName de DynamicTable).
     */
    private createFileLink(instance: any): HTMLElement {
        const link = document.createElement('a');
        const path = instance.getPath?.() ?? '';
        link.textContent = instance.getName?.() ?? path;
        link.href = '#';
        link.className = 'file-link';
        link.onclick = async (e) => {
            e.preventDefault();
            if (path && this.vault?.app?.open) {
                await this.vault.app.open(path);
            }
        };
        return link;
    }
}
