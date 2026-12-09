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
    /** Opérateur des groupes hiérarchiques : OR (union) ou AND (défaut) */
    operator?: 'AND' | 'OR';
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
    /**
     * Conditions par ENTRÉE du journal (ex: la timeline d'une action ne
     * montre que les entrées de suivie dont le champ action pointe vers
     * l'action courante). Les lignes filtrées sont en lecture seule :
     * le write-back écrirait le tableau filtré chez la fiche source et
     * détruirait ses autres entrées.
     */
    entryConditions?: { property: string; type?: string; value: string }[];
    /**
     * Valeurs initiales des nouvelles entrées ajoutées via le bouton +
     * sur les cibles de cette source ; "$current" est remplacé par le nom
     * de la fiche courante (ex: { action: "[[$current]]" } lie la
     * nouvelle entrée à l'action)
     */
    addTemplate?: Record<string, any>;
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
    /**
     * Affichage des envois groupés : badge (icône + nombre, défaut) ou
     * names (noms des contacts du groupe empilés, cliquables)
     */
    groupDisplay?: 'badge' | 'names';
    /**
     * Onglet à activer sur la fiche d'un contact du groupe quand on
     * clique sur son nom (groupDisplay: names) — ex: "Suivie"
     */
    groupOpenTab?: string;
    /** Sources additionnelles fusionnées dans la timeline */
    sources?: TimelineSourceConfig[];
    /**
     * Cibles d'ajout explicites du bouton + : fiches résolues depuis
     * des liens listés dans une propriété de la fiche courante (ex:
     * clients.contacts d'une Action). Sans cela, les cibles sont les
     * sources éditables + le journal local.
     */
    targets?: TimelineTargetConfig[];
}

export interface TimelineTargetConfig {
    /**
     * Chemin dans la fiche courante listant des liens vers des fiches
     * (ex: "clients.contacts" — les contacts de chaque entrée clients)
     */
    fromProperty: string;
    /** ObjectProperty de la fiche cible où écrire (défaut : property de l'item) */
    property?: string;
    /**
     * Valeurs initiales des nouvelles entrées écrites chez la cible ;
     * "$current" dans une valeur est remplacé par le nom de la fiche
     * courante (ex: { action: "[[$current]]" } lie la nouvelle entrée
     * à l'action)
     */
    addTemplate?: Record<string, any>;
    /** Libellé de la cible dans le menu (défaut : nom de la fiche) */
    label?: string;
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
    /** Définition de l'ObjectProperty ciblé (ajout groupé avec template) */
    def?: any;
    /** Journal ciblé (entrées courantes) */
    values?: any[];
    /** Écriture du journal ciblé */
    update?: (value: any) => Promise<void>;
    /**
     * Valeurs initiales des nouvelles entrées chez cette cible
     * (fusionnées dans le template de l'envoi groupé)
     */
    addTemplate?: Record<string, any>;
    add: () => Promise<void>;
}

/** Ligne membre d'un envoi groupé (même groupId chez plusieurs fiches) */
interface GroupMember {
    /** Fiche propriétaire du journal ; null = journal local */
    fiche: any | null;
    def: any;
    values: any[];
    update: (value: any) => Promise<void>;
    index: number;
    /** Libellé du contact pour le tooltip du badge */
    label: string;
    /**
     * Cellule _source de la ligne affichée ; null si la ligne est
     * masquée (groupe réduit à une seule ligne en mode names)
     */
    sourceTd: HTMLTableCellElement | null;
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
     * @param item     Configuration du timeline item
     * @param values   Entrées actuelles de l'ObjectProperty locale
     * @param update   Callback d'écriture de la propriété locale
     * @param priority Cibles du dernier ajout : leurs lignes passent en
     *                 premier à date égale (absent = journal local
     *                 prioritaire, ordre par défaut)
     */
    async render(
        item: TimelineItem,
        values: any[],
        update: (value: any) => Promise<void>,
        priority?: { local?: boolean; fiches?: any[] }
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
        // Envoi groupé : entrées partageant un groupId (clé invisible),
        // regroupées par id pour badge et suppression groupée
        const groupMap = new Map<string, GroupMember[]>();
        // En mode names, un groupe = UNE ligne (l'événement « un contact
        // envoyé à N personnes ») : les copies suivantes sont masquées
        const collapseGroups = item.groupDisplay === 'names';
        const seenGroups = new Set<string>();

        // 1. Journal local (fichier courant) : lignes éditables, suppression
        //    et édition identiques au rendu "table" de l'ObjectProperty
        const localRank = (priority == null || priority.local) ? 0 : 1;
        const localLabel = item.label ?? this.context?.getName?.() ?? 'Ce fichier';
        (values ?? []).forEach((entry: any, index: number) => {
            const groupId = entry?.groupId;
            const hidden = !!(collapseGroups && groupId && seenGroups.has(groupId));
            if (groupId) { seenGroups.add(groupId); }
            const built = hidden ? null : this.buildPropertyRow(entry, index, values, update, columns, {
                def: this.objectProperty,
                parentFiche: null,
                sourceLabel: item.label ?? '',
                onWrite: () => this.rerender(item, update, container),
                groupMap
            });
            if (built) {
                rows.push({
                    date: entry?.[sortProperty] ?? null,
                    rank: localRank,
                    element: built.element
                });
            }
            if (groupId) {
                groupMap.set(groupId, [...(groupMap.get(groupId) ?? []), {
                    fiche: null, def: this.objectProperty, values, update,
                    index, label: localLabel, sourceTd: built?.sourceTd ?? null
                }]);
            }
        });
        targets.push({
            label: localLabel,
            def: this.objectProperty,
            values,
            update,
            add: async () => {
                await this.objectProperty.addProperty(values, update, undefined as any);
                await this.rerender(item, update, container);
            }
        });

        // 2. Sources additionnelles
        for (const source of sources) {
            const fiches = source.class
                ? await this.resolveSource(
                    // operator DOIT être transmis : getFilesForTable le
                    // lit pour les groupes hiérarchiques (OU/AND) — sans
                    // lui, un "operator: OR" de config retombe sur AND
                    // et la source ne résout quasiment aucune fiche
                    { class: source.class, smartFilter: source.smartFilter, conditions: source.conditions, groups: source.groups, operator: source.operator },
                    this.context
                )
                : [this.context];
            if (source.property) {
                // Source filtrée par entrées : lecture seule (le write-back
                // écrirait le tableau filtré chez la fiche, détruisant ses
                // autres entrées) — pas de cible d'ajout, update no-op
                const entryFiltered = !!(source.entryConditions && source.entryConditions.length);
                // Entrées d'ObjectProperty d'autres fiches : éditables, write-back
                for (const fiche of fiches) {
                    const def = fiche.getProperty?.(source.property) ?? this.objectProperty;
                    let theirValues = await fiche.getPropertyValue?.(source.property);
                    if (typeof theirValues === 'string') {
                        try { theirValues = JSON.parse(theirValues); } catch { theirValues = []; }
                    }
                    if (!Array.isArray(theirValues)) { theirValues = []; }
                    if (entryFiltered) {
                        theirValues = (theirValues as any[]).filter(
                            (entry: any) => this.matchesEntryConditions(entry, source.entryConditions!)
                        );
                    }
                    const theirUpdate = entryFiltered
                        ? async () => {}
                        : async (newValues: any) => {
                            await fiche.updatePropertyValue?.(source.property!, newValues);
                        };
                    if (!entryFiltered) {
                        // Template des nouvelles entrées pour les cibles de
                        // cette source (ex: lien action [[$current]])
                        const sourceAddTemplate = this.resolveTemplateValues(source.addTemplate);
                        targets.push({
                            label: fiche.getName?.() ?? '',
                            fiche,
                            def,
                            values: theirValues,
                            update: theirUpdate,
                            addTemplate: sourceAddTemplate,
                            add: async () => {
                                await def.addProperty(theirValues, theirUpdate, undefined as any, sourceAddTemplate);
                                // Priorité à la fiche ciblée : la nouvelle ligne
                                // reste en haut même à date égale
                                await this.rerender(item, update, container, { fiches: [fiche] });
                            }
                        });
                    }
                    const sourceRank = priority?.fiches?.includes(fiche) ? 0 : 1;
                    (theirValues as any[]).forEach((entry: any, index: number) => {
                        const groupId = entry?.groupId;
                        const hidden = !!(collapseGroups && groupId && seenGroups.has(groupId));
                        if (groupId) { seenGroups.add(groupId); }
                        const built = hidden ? null : this.buildPropertyRow(entry, index, theirValues, theirUpdate, columns, {
                            def,
                            parentFiche: fiche,
                            sourceLabel: source.label ?? '',
                            onWrite: () => this.rerender(item, update, container),
                            groupMap,
                            readOnly: entryFiltered
                        });
                        if (built) {
                            rows.push({
                                date: entry?.[sortProperty] ?? null,
                                rank: sourceRank,
                                element: built.element
                            });
                        }
                        if (groupId) {
                            groupMap.set(groupId, [...(groupMap.get(groupId) ?? []), {
                                fiche, def, values: theirValues, update: theirUpdate,
                                index, label: fiche.getName?.() ?? '', sourceTd: built?.sourceTd ?? null
                            }]);
                        }
                    });
                }
            } else {
                // Fiches dérivées : lecture seule
                for (const instance of fiches) {
                    rows.push(await this.buildInstanceRow(instance, source, columns, sortProperty));
                }
            }
        }

        // Cibles d'ajout explicites (item.targets) : fiches listées par
        // une propriété de la fiche courante (ex: clients.contacts d'une
        // Action). Écriture chez la cible avec addTemplate (le lien
        // action est posé sur la nouvelle entrée pour qu'elle apparaisse
        // dans la timeline filtrée par entryConditions).
        for (const targetConfig of item.targets ?? []) {
            const targetFiches = await this.resolveTargetsFromProperty(targetConfig.fromProperty);
            for (const fiche of targetFiches) {
                const targetProperty = targetConfig.property ?? item.property;
                const def = fiche.getProperty?.(targetProperty) ?? this.objectProperty;
                let targetValues = await fiche.getPropertyValue?.(targetProperty);
                if (typeof targetValues === 'string') {
                    try { targetValues = JSON.parse(targetValues); } catch { targetValues = []; }
                }
                if (!Array.isArray(targetValues)) { targetValues = []; }
                const targetUpdate = async (newValues: any) => {
                    await fiche.updatePropertyValue?.(targetProperty, newValues);
                };
                const addTemplate = this.resolveTemplateValues(targetConfig.addTemplate);
                targets.push({
                    label: targetConfig.label ?? fiche.getName?.() ?? '',
                    fiche,
                    def,
                    values: targetValues,
                    update: targetUpdate,
                    addTemplate,
                    add: async () => {
                        await def.addProperty(targetValues, targetUpdate, undefined as any, addTemplate);
                        await this.rerender(item, update, container, { fiches: [fiche] });
                    }
                });
            }
        }

        // Envoi groupé : badge (défaut) ou noms empilés cliquables sur
        // chaque ligne d'un groupe de plusieurs fiches
        for (const members of groupMap.values()) {
            if (members.length < 2) { continue; }
            if (item.groupDisplay === 'names') {
                // Une seule ligne affichée par groupe (mode collapse) :
                // sa cellule _source liste tous les contacts
                for (const member of members) {
                    if (!member.sourceTd) { continue; }
                    member.sourceTd.textContent = '';
                    const names = document.createElement('div');
                    names.classList.add('timeline-group-names');
                    for (const groupMember of members) {
                        const fiche = groupMember.fiche ?? this.context;
                        const link = this.createFileLink(fiche, item.groupOpenTab);
                        link.textContent = groupMember.label;
                        names.appendChild(link);
                    }
                    member.sourceTd.appendChild(names);
                }
                continue;
            }
            const names = members.map((m) => m.label).join(', ');
            for (const member of members) {
                if (!member.sourceTd) { continue; }
                const badge = document.createElement('span');
                badge.classList.add('timeline-group-badge');
                this.vault?.app?.setIcon?.(badge, 'users');
                badge.title = `Envoi groupé : ${names}`;
                const count = document.createElement('span');
                count.textContent = String(members.length);
                badge.appendChild(count);
                member.sourceTd.appendChild(badge);
            }
        }

        // Bouton d'ajout : cible unique = ajout direct ; plusieurs cibles
        // éditables = menu de choix (Accueil, personnes, envoi groupé)
        const addButton = this.createAddButton(
            targets.length > 1
                ? () => this.toggleTargetMenu(targets, tableWrapper, item, update, container)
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
    private async rerender(item: TimelineItem, update: (value: any) => Promise<void>, container: HTMLElement, priority?: { local?: boolean; fiches?: any[] }): Promise<void> {
        try {
            let freshValues = await this.context.getPropertyValue?.(item.property);
            if (typeof freshValues === 'string') {
                try { freshValues = JSON.parse(freshValues); } catch { freshValues = []; }
            }
            if (!Array.isArray(freshValues)) { freshValues = []; }
            const fresh = await this.render(item, freshValues, update, priority);
            container.replaceWith(fresh);
        } catch (error) {
            console.error('Timeline : erreur au re-rendu après écriture', error);
        }
    }

    /**
     * Ligne d'entrées d'ObjectProperty (journal local ou d'une autre
     * fiche) : cellules via fillDisplay de la sous-propriété, update
     * branché sur le couple (values, update) de la fiche propriétaire.
     * Retourne aussi la cellule _source (accueil du badge de groupe).
     */
    private buildPropertyRow(
        entry: any,
        index: number,
        theirValues: any[],
        theirUpdate: (value: any) => Promise<void>,
        columns: TimelineColumnConfig[],
        opts: { def: any; parentFiche: any; sourceLabel: string; onWrite: () => Promise<void>; groupMap?: Map<string, GroupMember[]>; readOnly?: boolean }
    ): { element: HTMLTableRowElement; sourceTd: HTMLTableCellElement | null } {
        const row = document.createElement('tr');
        let sourceTd: HTMLTableCellElement | null = null;
        for (const col of columns) {
            const td = document.createElement('td');
            if (col.property === '_source') {
                if (opts.parentFiche) {
                    td.appendChild(this.createFileLink(opts.parentFiche));
                } else {
                    td.textContent = opts.sourceLabel;
                }
                sourceTd = td;
            } else if (col.property === '_name') {
                // Vide pour les lignes de propriété : l'origine est dans _source
            } else {
                const subDef = opts.def?.properties?.[col.property]
                    ?? this.objectProperty.properties?.[col.property];
                if (subDef?.fillDisplay) {
                    if (opts.readOnly) {
                        // Ligne filtrée par entryConditions : lecture seule
                        // (update no-op, flag static le temps du rendu)
                        const wasStatic = subDef.static;
                        subDef.static = true;
                        try {
                            td.appendChild(subDef.fillDisplay(entry?.[col.property], async () => {}));
                        } finally {
                            subDef.static = wasStatic;
                        }
                    } else {
                        td.appendChild(subDef.fillDisplay(
                            entry?.[col.property],
                            async (value: any) => await opts.def.updateObject(theirValues, theirUpdate, index, subDef, value)
                        ));
                    }
                } else {
                    td.textContent = entry?.[col.property] ?? '';
                }
            }
            row.appendChild(td);
        }
        const tdDelete = document.createElement('td');
        tdDelete.classList.add('metadata-object-delete-cell');
        if (opts.readOnly) {
            // Lecture seule : pas de suppression (l'index correspond au
            // tableau filtré, pas au journal complet de la fiche)
            row.appendChild(tdDelete);
            return { element: row, sourceTd };
        }
        // Bouton de suppression construit ici (mêmes icône/classes que
        // l'ObjectProperty) : removeProperty sans conteneur (pas de
        // reloadObjects dans la timeline), puis re-render complet
        const deleteButton = document.createElement('button');
        this.vault?.app?.setIcon?.(deleteButton, 'circle-minus');
        deleteButton.classList.add('metadata-delete-button');
        deleteButton.onclick = async () => {
            // Ligne d'un envoi groupé de plusieurs fiches : menu
            // « partout » ou « seulement celle-ci »
            const members = entry?.groupId ? opts.groupMap?.get(entry.groupId) : undefined;
            if (members && members.length > 1) {
                this.toggleDeleteMenu(deleteButton, members, {
                    deleteOnly: async () => {
                        await opts.def.removeProperty(theirValues, theirUpdate, index, undefined as any);
                    },
                    onWrite: opts.onWrite
                });
                return;
            }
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
        return { element: row, sourceTd };
    }

    /**
     * Menu de suppression d'une ligne d'envoi groupé : « Supprimer
     * partout » retire l'entrée chez chaque fiche du groupe (erreurs
     * isolées par fiche), « Supprimer seulement cette ligne » retire
     * uniquement l'entrée locale. Un seul re-render à la fin.
     */
    private toggleDeleteMenu(
        deleteButton: HTMLButtonElement,
        members: GroupMember[],
        handlers: { deleteOnly: () => Promise<void>; onWrite: () => Promise<void> }
    ): void {
        const cell = deleteButton.closest('td') ?? deleteButton.parentElement;
        const existing = document.querySelector('.timeline-delete-menu');
        if (existing) { existing.remove(); return; }
        const menu = document.createElement('div');
        menu.classList.add('timeline-delete-menu');

        const everywhere = document.createElement('button');
        everywhere.classList.add('timeline-delete-everywhere');
        everywhere.textContent = `Supprimer partout (${members.length})`;
        everywhere.onclick = async (e) => {
            e.stopPropagation();
            menu.remove();
            for (const member of members) {
                try {
                    await member.def.removeProperty(member.values, member.update, member.index, undefined as any);
                } catch (err) {
                    console.error(`Timeline : échec de suppression groupée chez "${member.label}"`, err);
                }
            }
            await handlers.onWrite();
        };
        menu.appendChild(everywhere);

        const only = document.createElement('button');
        only.classList.add('timeline-delete-only');
        only.textContent = 'Supprimer seulement cette ligne';
        only.onclick = async (e) => {
            e.stopPropagation();
            menu.remove();
            try {
                await handlers.deleteOnly();
            } catch (err) {
                console.error('Timeline : échec de suppression d\'une ligne', err);
                return;
            }
            await handlers.onWrite();
        };
        menu.appendChild(only);

        (cell as HTMLElement).appendChild(menu);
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
     * plusieurs cibles éditables existent : ajout direct chez une cible,
     * ou modale d'envoi groupé (une entrée identique chez plusieurs).
     */
    private toggleTargetMenu(
        targets: EditableTarget[],
        wrapper: HTMLElement,
        item: TimelineItem,
        update: (value: any) => Promise<void>,
        container: HTMLElement
    ): void {
        const existing = wrapper.querySelector('.timeline-add-target-menu');
        if (existing) { existing.remove(); return; }
        const menu = document.createElement('div');
        menu.classList.add('timeline-add-target-menu');

        // Envoi groupé : modale (cibles multiples + template partagé)
        const groupOption = document.createElement('button');
        groupOption.classList.add('timeline-add-target', 'timeline-add-target-group');
        groupOption.textContent = 'Envoi groupé...';
        groupOption.onclick = (e) => {
            e.stopPropagation();
            menu.remove();
            this.openGroupModal(targets, wrapper, item, update, container);
        };
        menu.appendChild(groupOption);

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
     * Modale d'envoi groupé : cibles à cocher (Accueil + personnes),
     * type de contact, description et date partagés. À la validation,
     * une entrée identique — mêmes valeurs de template, même groupId
     * invisible — est écrite chez chaque cible cochée (erreurs isolées,
     * un seul re-render, nouvelles lignes en tête).
     */
    private openGroupModal(
        targets: EditableTarget[],
        wrapper: HTMLElement,
        item: TimelineItem,
        update: (value: any) => Promise<void>,
        container: HTMLElement
    ): void {
        wrapper.querySelector('.timeline-add-target-menu')?.remove();
        // Overlay plein écran : la modale reste cliquable même quand la
        // timeline est en bas de la vue (un positionnement absolu dans
        // le tableau est rogné par les conteneurs parents dans Obsidian)
        const existing = document.querySelector('.timeline-group-modal-backdrop');
        if (existing) { existing.remove(); return; }

        const backdrop = document.createElement('div');
        backdrop.classList.add('timeline-group-modal-backdrop');
        backdrop.onclick = () => backdrop.remove();

        const modal = document.createElement('div');
        modal.classList.add('timeline-group-modal');
        modal.onclick = (e) => e.stopPropagation();
        backdrop.appendChild(modal);

        // Cibles
        const checkboxes: HTMLInputElement[] = [];
        for (const target of targets) {
            const row = document.createElement('label');
            row.classList.add('timeline-group-target-row');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.classList.add('timeline-group-target');
            checkbox.dataset.label = target.label;
            checkboxes.push(checkbox);
            row.appendChild(checkbox);
            row.appendChild(document.createTextNode(` ${target.label}`));
            modal.appendChild(row);
        }

        // Type de contact (options de la sous-propriété locale "type")
        const typeDef: any = this.objectProperty.properties?.['type'];
        if (typeDef?.options) {
            const label = document.createElement('label');
            label.classList.add('timeline-group-field');
            const typeSelect = document.createElement('select');
            typeSelect.classList.add('timeline-group-type');
            const empty = document.createElement('option');
            empty.value = '';
            empty.textContent = typeDef.title ?? 'Type';
            typeSelect.appendChild(empty);
            for (const opt of typeDef.options) {
                const option = document.createElement('option');
                option.value = opt.name;
                option.textContent = opt.name;
                typeSelect.appendChild(option);
            }
            label.appendChild(typeSelect);
            modal.appendChild(label);
        }

        // Description
        const descLabel = document.createElement('label');
        descLabel.classList.add('timeline-group-field');
        const description = document.createElement('textarea');
        description.classList.add('timeline-group-description');
        description.placeholder = 'Description (copiée chez tous les contacts)';
        descLabel.appendChild(description);
        modal.appendChild(descLabel);

        // Date (défaut : aujourd'hui)
        const dateLabel = document.createElement('label');
        dateLabel.classList.add('timeline-group-field');
        const dateInput = document.createElement('input');
        dateInput.type = 'date';
        dateInput.classList.add('timeline-group-date');
        const now = new Date();
        dateInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        dateLabel.appendChild(dateInput);
        modal.appendChild(dateLabel);

        // Actions
        const actions = document.createElement('div');
        actions.classList.add('timeline-group-actions');
        const cancelButton = document.createElement('button');
        cancelButton.classList.add('timeline-group-cancel');
        cancelButton.textContent = 'Annuler';
        cancelButton.onclick = () => backdrop.remove();
        actions.appendChild(cancelButton);
        const addButton = document.createElement('button');
        addButton.classList.add('timeline-group-add', 'mod-cta');
        addButton.textContent = 'Envoyer';
        addButton.onclick = async () => {
            const checked = targets.filter((_, i) => checkboxes[i].checked);
            if (!checked.length) { return; }
            const groupId = (globalThis as any).crypto?.randomUUID?.()
                ?? `grp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const template: Record<string, any> = { groupId };
            const typeSelect = modal.querySelector('.timeline-group-type') as HTMLSelectElement | null;
            if (typeSelect?.value) { template.type = typeSelect.value; }
            if (description.value) { template.description = description.value; }
            if (dateInput.value) { template.date = dateInput.value; }

            const priority: { local: boolean; fiches: any[] } = { local: false, fiches: [] };
            for (const target of checked) {
                try {
                    // addTemplate de la cible (ex: lien action) fusionné
                    // avec les champs partagés de la modale
                    const mergedTemplate = { ...(target.addTemplate ?? {}), ...template };
                    await target.def!.addProperty(target.values, target.update, undefined as any, mergedTemplate);
                    if (target.fiche) { priority.fiches.push(target.fiche); }
                    else { priority.local = true; }
                } catch (err) {
                    console.error(`Timeline : échec d'ajout groupé chez "${target.label}"`, err);
                }
            }
            backdrop.remove();
            await this.rerender(item, update, container, priority);
        };
        actions.appendChild(addButton);
        modal.appendChild(actions);

        document.body.appendChild(backdrop);
    }

    /**
     * Lien cliquable vers le fichier d'une instance dérivée (même mécanique
     * que la colonne _fileName de DynamicTable).
     */
    /**
     * Résout les fiches cibles listées par un chemin de la fiche courante
     * (ex: "clients.contacts" — les liens contacts de chaque entrée
     * clients). Dédoublonnées par chemin, liens cassés ignorés.
     */
    private async resolveTargetsFromProperty(path: string): Promise<any[]> {
        const parts = path.split('.');
        const base = await this.context?.getPropertyValue?.(parts[0]);
        const leafParts = parts.slice(1);
        const links: string[] = [];
        const collect = (value: any) => {
            if (typeof value === 'string') {
                if (value.trim()) { links.push(value.trim()); }
            } else if (Array.isArray(value)) {
                value.forEach(collect);
            } else if (value && typeof value === 'object' && leafParts.length) {
                let nested: any = value;
                for (const key of leafParts) { nested = nested?.[key]; }
                collect(nested);
            }
        };
        collect(base);

        const fiches: any[] = [];
        const seen = new Set<string>();
        for (const link of links) {
            const fiche = await this.vault?.getFromLink?.(link);
            const key = fiche?.getPath?.() ?? link;
            if (fiche && !seen.has(key)) {
                seen.add(key);
                fiches.push(fiche);
            }
        }
        return fiches;
    }

    /**
     * Valeurs initiales d'une nouvelle entrée : "$current" dans une valeur
     * est remplacé par le nom de la fiche courante (ex: "[[$current]]"
     * devient "[[Nom de l'action]]").
     */
    private resolveTemplateValues(template?: Record<string, any>): Record<string, any> | undefined {
        if (!template) { return undefined; }
        const currentName = this.context?.getName?.() ?? '';
        const resolved: Record<string, any> = {};
        for (const [key, value] of Object.entries(template)) {
            resolved[key] = typeof value === 'string'
                ? value.replace('$current', currentName)
                : value;
        }
        return resolved;
    }

    /**
     * Conditions par entrée d'un journal source. `$current` (comme le
     * filtre des tables) compare par containment insensible à la casse
     * avec le nom de la fiche courante — l'entrée `action: "[[Nom]]"`
     * contient le nom de l'action courante.
     */
    private matchesEntryConditions(entry: any, conditions: { property: string; type?: string; value: string }[]): boolean {
        for (const condition of conditions) {
            const raw = entry?.[condition.property];
            const itemValue = raw == null ? '' : String(raw).toLowerCase();
            const target = String(condition.value ?? '');
            let matches: boolean;
            if (target.toLowerCase() === '$current') {
                const name = String(this.context?.getName?.() ?? '').toLowerCase().replace(/\.md$/i, '');
                matches = name !== '' && itemValue.includes(name);
            } else if (condition.type === 'contains') {
                matches = itemValue.includes(target.toLowerCase());
            } else {
                matches = itemValue === target.toLowerCase();
            }
            if (!matches) { return false; }
        }
        return true;
    }

    /**
     * Lien cliquable vers le fichier d'une instance (même mécanique
     * que la colonne _fileName de DynamicTable). tab : onglet à activer
     * sur la fiche ouverte (ex: "Suivie" pour un contact d'un envoi
     * groupé).
     */
    private createFileLink(instance: any, tab?: string): HTMLElement {
        const link = document.createElement('a');
        const path = instance.getPath?.() ?? '';
        link.textContent = instance.getName?.() ?? path;
        link.href = '#';
        link.className = 'file-link';
        link.onclick = async (e) => {
            e.preventDefault();
            if (path && this.vault?.app?.open) {
                if (tab) {
                    await this.vault.app.open(path, false, { tab });
                } else {
                    await this.vault.app.open(path);
                }
            }
        };
        return link;
    }
}
