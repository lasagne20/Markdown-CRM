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

export interface TimelineActionConfig {
    /** Source des instances dérivées (source de table : class/smartFilter/conditions/groups) */
    source: any;
    /** Propriété de l'instance portant la date de chronologie (défaut : "date") */
    date?: string;
    /** Valeur affichée dans la colonne type (défaut : "Action") */
    typeLabel?: string;
}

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
    /** Valeurs fixes pour les colonnes absentes d'une ligne (lignes dérivées) */
    defaults?: Record<string, any>;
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
    /**
     * @deprecated Instance dérivées fusionnées — converti automatiquement
     * en source générique ; conservé pour les configs existantes
     */
    actions?: TimelineActionConfig;
}

/** Source normalisée : la config legacy `actions` porte un marqueur */
interface NormalizedSource extends TimelineSourceConfig {
    legacy?: boolean;
}

interface TimelineRow {
    date: string | null;
    element: HTMLTableRowElement;
}

/** Cible du bouton + : où écrire un nouvel élément de suivi */
interface EditableTarget {
    label: string;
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
     * @param item            Configuration du timeline item
     * @param values          Entrées actuelles de l'ObjectProperty locale
     * @param update          Callback d'écriture de la propriété locale
     * @param actionInstances Instances dérivées déjà résolues (config
     *                        legacy `actions`) ; si absent, elles sont
     *                        résolues ici via resolveSource
     */
    async render(
        item: TimelineItem,
        values: any[],
        update: (value: any) => Promise<void>,
        actionInstances?: any[] | null
    ): Promise<HTMLElement> {
        const localSubProperties: any[] = Object.values(this.objectProperty.properties ?? {});
        const columns: TimelineColumnConfig[] = (item.columns && item.columns.length)
            ? item.columns
            : localSubProperties.map((p) => ({ property: p.name, title: p.title || p.name }));
        const sortProperty = item.sortProperty ?? 'date';
        const sources = this.normalizeSources(item);

        // Compat historique : le render peut recevoir des instances dérivées
        // sans config item.actions (ancien contrat du 4e paramètre) — elles
        // sont rendues telles quelles, avec les défauts historiques
        if (actionInstances != null && !sources.some((s) => s.legacy)) {
            sources.push({
                label: 'Action',
                dateProperty: 'date',
                nameColumn: 'description',
                defaults: { type: 'Action' },
                legacy: true
            });
        }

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
        (values ?? []).forEach((entry: any, index: number) => {
            rows.push({
                date: entry?.[sortProperty] ?? null,
                element: this.buildPropertyRow(entry, index, values, update, columns, {
                    def: this.objectProperty,
                    parentFiche: null,
                    sourceLabel: item.label ?? '',
                    deleteContainer: container
                })
            });
        });
        targets.push({
            label: item.label ?? this.context?.getName?.() ?? 'Ce fichier',
            add: async () => { await this.objectProperty.addProperty(values, update, container); }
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
                        add: async () => { await def.addProperty(theirValues, theirUpdate, undefined as any); }
                    });
                    (theirValues as any[]).forEach((entry: any, index: number) => {
                        rows.push({
                            date: entry?.[sortProperty] ?? null,
                            element: this.buildPropertyRow(entry, index, theirValues, theirUpdate, columns, {
                                def,
                                parentFiche: fiche,
                                sourceLabel: source.label ?? '',
                                deleteContainer: undefined
                            })
                        });
                    });
                }
            } else {
                // Fiches dérivées : lecture seule
                let instances = fiches;
                if (source.legacy && actionInstances != null) {
                    instances = actionInstances;
                }
                for (const instance of instances) {
                    rows.push(await this.buildInstanceRow(instance, source, columns, sortProperty));
                }
            }
        }

        // Bouton d'ajout : cible unique = bouton historique de l'ObjectProperty ;
        // plusieurs cibles éditables = menu de choix (Accueil, personnes...)
        if (targets.length <= 1) {
            const addButton = this.objectProperty.createAddButton(values, update, container);
            addButton.style.position = 'absolute';
            addButton.style.top = '0';
            addButton.style.right = '0';
            tableWrapper.appendChild(addButton);
        } else {
            const addButton = this.createTargetAddButton(targets, tableWrapper);
            addButton.style.position = 'absolute';
            addButton.style.top = '0';
            addButton.style.right = '0';
            tableWrapper.appendChild(addButton);
        }

        // Fusion chronologique : les entrées sans date restent en fin
        const asc = item.sort === 'asc';
        const compare = (a: TimelineRow, b: TimelineRow) => {
            if (a.date === null && b.date === null) { return 0; }
            if (a.date === null) { return 1; }
            if (b.date === null) { return -1; }
            return asc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
        };
        rows.sort(compare).forEach((row) => table.appendChild(row.element));

        return container;
    }

    /**
     * Convertit la config en sources normalisées. La config legacy
     * `actions` devient une source dérivée générique : label/typeLabel,
     * colonne date dédiée, lien vers la fiche dans la colonne description
     * — rendu strictement identique à l'ancien chemin dédié.
     */
    private normalizeSources(item: TimelineItem): NormalizedSource[] {
        const sources: NormalizedSource[] = [...(item.sources ?? [])];
        if (item.actions) {
            sources.push({
                class: item.actions.source?.class,
                smartFilter: item.actions.source?.smartFilter,
                conditions: item.actions.source?.conditions,
                groups: item.actions.source?.groups,
                label: item.actions.typeLabel ?? 'Action',
                dateProperty: item.actions.date ?? 'date',
                nameColumn: 'description',
                defaults: { type: item.actions.typeLabel ?? 'Action' },
                legacy: true
            });
        }
        return sources;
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
        opts: { def: any; parentFiche: any; sourceLabel: string; deleteContainer?: HTMLElement }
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
        const deleteButton = opts.def.createDeleteButton
            ? opts.def.createDeleteButton(theirValues, theirUpdate, index, opts.deleteContainer)
            : document.createElement('button');
        deleteButton.classList.add('metadata-object-delete-button');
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
     * valeurs fixes via defaults, lien vers la fiche dans nameColumn ou
     * la pseudo-colonne _name.
     */
    private async buildInstanceRow(
        instance: any,
        source: NormalizedSource,
        columns: TimelineColumnConfig[],
        sortProperty: string
    ): Promise<TimelineRow> {
        const row = document.createElement('tr');
        row.classList.add('timeline-action-row');

        const date = (await this.readInstanceValue(instance, source.dateProperty ?? sortProperty)) ?? null;

        for (const col of columns) {
            const td = document.createElement('td');
            if (col.property === '_source') {
                td.textContent = source.label ?? source.class ?? '';
            } else if (col.property === '_name' || col.property === source.nameColumn) {
                td.appendChild(this.createFileLink(instance));
            } else {
                const value = await this.readInstanceValue(instance, col.property);
                const display = value ?? source.defaults?.[col.property] ?? '';
                td.textContent = String(display ?? '');
            }
            row.appendChild(td);
        }

        // Cellule suppression vide : une ligne dérivée ne se supprime pas
        row.appendChild(document.createElement('td'));
        return { date: date == null ? null : String(date), element: row };
    }

    /**
     * Bouton + quand plusieurs cibles éditables existent : ouvre un menu
     * « qui avez-vous contacté ? » ; le choix déclenche l'ajout chez la
     * cible (journal local ou fiche d'une source).
     */
    private createTargetAddButton(targets: EditableTarget[], wrapper: HTMLElement): HTMLButtonElement {
        const addButton = document.createElement('button');
        this.vault?.app?.setIcon?.(addButton, 'circle-plus');
        addButton.classList.add('metadata-add-button');
        addButton.onclick = () => {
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
                    await target.add();
                };
                menu.appendChild(option);
            }
            wrapper.appendChild(menu);
        };
        return addButton;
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
