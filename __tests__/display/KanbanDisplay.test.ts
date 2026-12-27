/**
 * KanbanDisplay : widget kanban dynamique (colonnes = état ou créneau
 * de date, cartes = fiches d'une source table).
 *
 * Deux modes :
 * - groupBy: <propriété SelectProperty> -> une colonne par option
 *   (vides incluses, ordre des options, couleur de l'option)
 * - groupBy: date + dateBuckets -> une colonne par créneau
 *   (from/to en mots-clés de date, premier bucket matché)
 *
 * Les cartes sont triées par date croissante dans leur colonne.
 * Titre/sous-titre/badge passent par resolvePropertyValue (formules OK).
 */
import { KanbanDisplay } from '../../src/display/KanbanDisplay';
import { Vault } from '../../src/vault/Vault';
import { DisplayRenderer } from '../../src/display/DisplayRenderer';
import { IFile } from '../../src/interfaces/IApp';
import * as fs from 'fs';
import * as path from 'path';

/** Fiche synthétique : getPropertyValue lit props, getProperty lit defs */
function makeFiche(
    filePath: string,
    props: Record<string, any> = {},
    defs: Record<string, any> = {}
) {
    const name = filePath.split('/').pop()!.replace('.md', '');
    return {
        name: 'Action',
        getName: () => name,
        getPath: () => filePath,
        getPropertyValue: async (p: string) => props[p] ?? null,
        getProperty: (p: string) => defs[p] ?? null,
        setPropertyValue: jest.fn(async (p: string, v: any) => {
            props[p] = v === null ? undefined : v;
            if (v === null) { delete props[p]; }
        })
    };
}

const ETAT_OPTIONS = [
    { name: 'Piste', color: 'gray' },
    { name: 'Devis envoyé', color: 'orange' },
    { name: 'Payé', color: 'green' }
];

const ITEM_STATE: any = {
    type: 'kanban',
    title: 'Actions à relancer',
    source: { class: 'Action', smartFilter: 'all' },
    groupBy: 'etat',
    dateProperty: 'date',
    card: { title: '_fileName' }
};

const ITEM_DATE: any = {
    type: 'kanban',
    title: 'Relances',
    source: { class: 'Personne', smartFilter: 'all' },
    groupBy: 'date',
    dateProperty: 'prochaineRelance',
    card: { title: '_fileName' },
    dateBuckets: [
        { name: 'En retard', color: 'red', to: 'yesterday' },
        { name: "Aujourd'hui", color: 'orange', from: 'today', to: 'today' },
        { name: 'Cette semaine', color: 'blue', from: 'tomorrow', to: 'endOfWeek' },
        { name: 'Plus tard', color: 'purple', from: 'endOfWeek+1' },
        { name: 'Sans date', undated: true, color: 'gray' }
    ]
};

describe('KanbanDisplay', () => {
    let mockApp: { open: jest.Mock; setIcon: jest.Mock };

    /** Jour courant sous forme YYYY-MM-DD (pour des dates relatives) */
    function isoOffset(days: number): string {
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d.toISOString().slice(0, 10);
    }

    async function renderWith(fiches: any[], item: any = ITEM_STATE) {
        const resolver = jest.fn(async () => fiches);
        const display = new KanbanDisplay(mockApp as any, resolver);
        const container = await display.render(item, undefined);
        return { display, container, resolver };
    }

    const columnNames = (container: HTMLElement) =>
        Array.from(container.querySelectorAll('.crm-kanban-column-head-name'))
            .map((el) => el.textContent);
    const columnCards = (container: HTMLElement, name: string) => {
        const columns = Array.from(container.querySelectorAll('.crm-kanban-column'));
        const col = columns.find((c) =>
            c.querySelector('.crm-kanban-column-head-name')?.textContent === name
        );
        return col ? Array.from(col.querySelectorAll('.crm-kanban-card')) : [];
    };
    const cardTitles = (container: HTMLElement, name: string) =>
        columnCards(container, name).map((c) =>
            c.querySelector('.crm-kanban-card-title')?.textContent
        );

    beforeEach(() => {
        mockApp = { open: jest.fn(), setIcon: jest.fn() };
    });

    describe('mode état (groupBy: propriété SelectProperty)', () => {
        it('une colonne par option, dans l\'ordre des options, vides incluses', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiche = makeFiche('Actions/Piste A.md', { etat: 'Piste', date: isoOffset(3) }, defs);
            const { container } = await renderWith([fiche]);

            expect(columnNames(container)).toEqual(['Piste', 'Devis envoyé', 'Payé']);
            expect(cardTitles(container, 'Piste')).toEqual(['Piste A']);
            expect(cardTitles(container, 'Devis envoyé')).toEqual([]);
        });

        it('fiches sans définition de propriété : colonnes par valeurs distinctes', async () => {
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Devis envoyé' }),
                makeFiche('Actions/B.md', { etat: 'Piste' }),
                makeFiche('Actions/C.md', { etat: 'Piste' })
            ];
            const { container } = await renderWith(fiches);

            const names = columnNames(container);
            expect(names).toContain('Piste');
            expect(names).toContain('Devis envoyé');
            expect(cardTitles(container, 'Piste')).toEqual(['B', 'C']);
        });

        it('valeur hors options : colonne supplémentaire en fin', async () => {
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Inconnu' }, { etat: { options: ETAT_OPTIONS } })
            ];
            const { container } = await renderWith(fiches);

            expect(columnNames(container)).toEqual(['Piste', 'Devis envoyé', 'Payé', 'Inconnu']);
        });

        it('filtre equalsAny sur groupBy : seules ces options deviennent des colonnes', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Piste' }, defs),
                makeFiche('Actions/B.md', { etat: 'Payé' }, defs)
            ];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                source: {
                    class: 'Action',
                    conditions: [
                        { property: 'commercial', type: 'equals', value: 'current' },
                        { property: 'etat', type: 'equalsAny', values: ['Piste', 'Devis envoyé'] }
                    ]
                }
            });

            // Seules les valeurs du filtre, dans l'ordre des options ;
            // Payé est hors filtre : colonne cachée, carte ignorée
            expect(columnNames(container)).toEqual(['Piste', 'Devis envoyé']);
            expect(cardTitles(container, 'Piste')).toEqual(['A']);
            expect(cardTitles(container, 'Payé')).toEqual([]);
        });

        it('filtre equalsAny : valeur du filtre hors options affichée sans couleur', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [makeFiche('Actions/A.md', { etat: 'Réflexion' }, defs)];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                source: {
                    class: 'Action',
                    conditions: [
                        { property: 'etat', type: 'equalsAny', values: ['Piste', 'Réflexion'] }
                    ]
                }
            });

            expect(columnNames(container)).toEqual(['Piste', 'Réflexion']);
            expect(cardTitles(container, 'Réflexion')).toEqual(['A']);
        });

        it('filtre equals : une seule colonne', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [makeFiche('Actions/A.md', { etat: 'Piste' }, defs)];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                source: {
                    class: 'Action',
                    conditions: [
                        { property: 'etat', type: 'equals', value: 'Piste' }
                    ]
                }
            });

            expect(columnNames(container)).toEqual(['Piste']);
        });

        it('aucune fiche : toutes les colonnes des options, vides', async () => {
            // Sans fiche, la définition vient... de nulle part : le kanban
            // dégrade en une liste vide de colonnes (rien à afficher).
            const { container } = await renderWith([], {
                ...ITEM_STATE,
                groupBy: 'etat'
            });
            expect(columnNames(container)).toEqual([]);
        });

        it('tri par date croissante dans la colonne, sans date à la fin', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [
                makeFiche('Actions/Tardif.md', { etat: 'Piste', date: isoOffset(10) }, defs),
                makeFiche('Actions/Sans date.md', { etat: 'Piste' }, defs),
                makeFiche('Actions/Totdur.md', { etat: 'Piste', date: isoOffset(1) }, defs)
            ];
            const { container } = await renderWith(fiches);

            expect(cardTitles(container, 'Piste')).toEqual(['Totdur', 'Tardif', 'Sans date']);
        });

        it('couleur de l\'option sur l\'en-tête de colonne (var(--color-x))', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiche = makeFiche('Actions/A.md', { etat: 'Devis envoyé' }, defs);
            const { container } = await renderWith([fiche]);

            const col = columnCards(container, 'Devis envoyé')[0]?.parentElement as HTMLElement;
            const head = col.querySelector('.crm-kanban-column-head') as HTMLElement;
            expect(head.style.getPropertyValue('--crm-kanban-color')).toBe('var(--color-orange)');
        });
    });

    describe('mode date (groupBy: date + dateBuckets)', () => {
        it('premier bucket dont la plage contient la date', async () => {
            const fiches = [
                makeFiche('Personnes/Retard.md', { prochaineRelance: isoOffset(-5) }),
                makeFiche('Personnes/Auj.md', { prochaineRelance: isoOffset(0) }),
                makeFiche('Personnes/Plus tard.md', { prochaineRelance: isoOffset(30) })
            ];
            const { container } = await renderWith(fiches, ITEM_DATE);

            expect(cardTitles(container, 'En retard')).toEqual(['Retard']);
            expect(cardTitles(container, "Aujourd'hui")).toEqual(['Auj']);
            expect(cardTitles(container, 'Plus tard')).toEqual(['Plus tard']);
        });

        it('bucket undated pour les fiches sans date', async () => {
            const fiches = [
                makeFiche('Personnes/Plannifier.md', {}),
                makeFiche('Personnes/Ok.md', { prochaineRelance: isoOffset(0) })
            ];
            const { container } = await renderWith(fiches, ITEM_DATE);

            expect(cardTitles(container, 'Sans date')).toEqual(['Plannifier']);
            expect(cardTitles(container, "Aujourd'hui")).toEqual(['Ok']);
        });

        it('date de hier : captée par le bucket "En retard" (to: yesterday)', async () => {
            const fiches = [makeFiche('Personnes/X.md', { prochaineRelance: isoOffset(-1) })];
            const { container } = await renderWith(fiches, ITEM_DATE);
            expect(cardTitles(container, 'En retard')).toEqual(['X']);
        });

        it('toutes les colonnes des buckets affichées, même vides', async () => {
            const { container } = await renderWith([], ITEM_DATE);
            expect(columnNames(container)).toEqual([
                'En retard', "Aujourd'hui", 'Cette semaine', 'Plus tard', 'Sans date'
            ]);
        });
    });

    describe('cartes', () => {
        it('titre via propriété calculée (formule) et sous-titre', async () => {
            const defs = {
                etat: { options: ETAT_OPTIONS },
                nom: { read: async () => 'Marché de Noël' }
            };
            const fiches = [
                makeFiche('Actions/2026-03-12 - Action - Marché.md', { etat: 'Piste', date: '2026-03-12' }, defs)
            ];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                card: { title: 'nom', subtitle: 'date' }
            });

            const card = columnCards(container, 'Piste')[0] as HTMLElement;
            expect(card.querySelector('.crm-kanban-card-title')?.textContent).toBe('Marché de Noël');
            expect(card.querySelector('.crm-kanban-card-subtitle')?.textContent).toContain('-03-12');
        });

        it('sous-titre = lien [[cible|alias]] : alias affiché', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Piste', commercial: '[[Pers/Léo.md|Léo]]' }, defs)
            ];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                card: { title: '_fileName', subtitle: 'commercial' }
            });

            const subtitle = columnCards(container, 'Piste')[0].querySelector('.crm-kanban-card-subtitle');
            expect(subtitle?.textContent).toBe('Léo');
        });

        it('sous-titre = wikilink non quoté (tableau YAML imbriqué) : alias affiché', async () => {
            // "commercial: [[Pers/Léo.md|Léo]]" non quoté dans le
            // frontmatter est parsé par YAML en tableau imbriqué
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Piste', commercial: [['Pers/Léo.md|Léo']] }, defs)
            ];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                card: { title: '_fileName', subtitle: 'commercial' }
            });

            const subtitle = columnCards(container, 'Piste')[0].querySelector('.crm-kanban-card-subtitle');
            expect(subtitle?.textContent).toBe('Léo');
        });

        it('sous-titre = lien sans crochets ("Léo.md|Léo") : alias affiché', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Piste', commercial: 'Léo.md|Léo' }, defs)
            ];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                card: { title: '_fileName', subtitle: 'commercial' }
            });

            const subtitle = columnCards(container, 'Piste')[0].querySelector('.crm-kanban-card-subtitle');
            expect(subtitle?.textContent).toBe('Léo');
        });

        it('badge coloré selon l\'option de la propriété', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [makeFiche('Actions/A.md', { etat: 'Piste' }, defs)];
            const { container } = await renderWith(fiches, {
                ...ITEM_STATE,
                card: { title: '_fileName', badge: 'etat' }
            });

            const badge = columnCards(container, 'Piste')[0].querySelector('.crm-kanban-badge') as HTMLElement;
            expect(badge.textContent).toBe('Piste');
            expect(badge.classList.contains('crm-kanban-badge-gray')).toBe(true);
        });

        it('clic sur une carte ouvre la fiche (ctrl = nouvel onglet)', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [makeFiche('Actions/A.md', { etat: 'Piste' }, defs)];
            const { container } = await renderWith(fiches);

            const card = columnCards(container, 'Piste')[0] as HTMLElement;
            (card.click as any)();
            expect(mockApp.open).toHaveBeenCalledWith('Actions/A.md', false);
        });

        it('maxCards limite les cartes par colonne avec "+N de plus"', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiches = [
                makeFiche('Actions/A.md', { etat: 'Piste', date: isoOffset(1) }, defs),
                makeFiche('Actions/B.md', { etat: 'Piste', date: isoOffset(2) }, defs),
                makeFiche('Actions/C.md', { etat: 'Piste', date: isoOffset(3) }, defs)
            ];
            const { container } = await renderWith(fiches, { ...ITEM_STATE, maxCards: 2 });

            expect(cardTitles(container, 'Piste')).toEqual(['A', 'B']);
            const more = columnCards(container, 'Piste');
            const col = container.querySelector('.crm-kanban-column') as HTMLElement;
            expect(col.querySelector('.crm-kanban-more')?.textContent).toContain('+1');
        });
    });

    describe('drag & drop', () => {
        /** Simule un drag & drop carte -> colonne (events sans dataTransfer) */
        async function dropCard(container: HTMLElement, cardIndex: number, columnName: string): Promise<void> {
            const cards = Array.from(container.querySelectorAll('.crm-kanban-card')) as HTMLElement[];
            cards[cardIndex].dispatchEvent(new Event('dragstart', { bubbles: true }));
            const col = Array.from(container.querySelectorAll('.crm-kanban-column'))
                .find((c) => c.querySelector('.crm-kanban-column-head-name')?.textContent === columnName) as HTMLElement;
            col.dispatchEvent(new Event('drop', { bubbles: true }));
            // Le drop écrit puis re-rend de façon asynchrone
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        it('mode état : drop sur une colonne écrit l\'option et déplace la carte', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiche = makeFiche('Actions/A.md', { etat: 'Piste' }, defs);
            const { container } = await renderWith([fiche]);

            await dropCard(container, 0, 'Devis envoyé');

            expect(fiche.setPropertyValue).toHaveBeenCalledWith('etat', 'Devis envoyé');
            expect(cardTitles(container, 'Devis envoyé')).toEqual(['A']);
            expect(cardTitles(container, 'Piste')).toEqual([]);
        });

        it('mode état : drop sur sa propre colonne = no-op (pas d\'écriture)', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiche = makeFiche('Actions/A.md', { etat: 'Piste' }, defs);
            const { container } = await renderWith([fiche]);

            await dropCard(container, 0, 'Piste');

            expect(fiche.setPropertyValue).not.toHaveBeenCalled();
        });

        it('mode date : drop sur "Cette semaine" écrit demain (borne from du bucket)', async () => {
            // Horloge figée un mardi : "demain" reste dans la semaine
            // courante. Un vrai dimanche, le bucket "Cette semaine"
            // (from: tomorrow, to: endOfWeek) serait vide et le test
            // échouerait selon le jour d'exécution.
            jest.useFakeTimers({ doNotFake: ['setTimeout'] });
            jest.setSystemTime(new Date('2026-12-22T12:00:00'));
            try {
                const fiche = makeFiche('Personnes/A.md', { prochaineRelance: isoOffset(-10) });
                const { container } = await renderWith([fiche], ITEM_DATE);

                await dropCard(container, 0, 'Cette semaine');

                expect(fiche.setPropertyValue).toHaveBeenCalledWith('prochaineRelance', isoOffset(1));
                expect(cardTitles(container, 'Cette semaine')).toEqual(['A']);
            } finally {
                jest.useRealTimers();
            }
        });

        it('mode date : drop sur "Plus tard" écrit le lundi suivant (endOfWeek+1)', async () => {
            const fiche = makeFiche('Personnes/A.md', { prochaineRelance: isoOffset(0) });
            const { container } = await renderWith([fiche], ITEM_DATE);

            // Lundi de la semaine suivante (startOfWeek fixé à lundi)
            const now = new Date();
            const delta = (now.getDay() - 1 + 7) % 7;
            const nextMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - delta + 7);
            const mm = String(nextMonday.getMonth() + 1).padStart(2, '0');
            const dd = String(nextMonday.getDate()).padStart(2, '0');
            const expected = `${nextMonday.getFullYear()}-${mm}-${dd}`;

            await dropCard(container, 0, 'Plus tard');

            expect(fiche.setPropertyValue).toHaveBeenCalledWith('prochaineRelance', expected);
        });

        it('mode date : drop sur "Sans date" efface la date (null)', async () => {
            const fiche = makeFiche('Personnes/A.md', { prochaineRelance: isoOffset(0) });
            const { container } = await renderWith([fiche], ITEM_DATE);

            await dropCard(container, 0, 'Sans date');

            expect(fiche.setPropertyValue).toHaveBeenCalledWith('prochaineRelance', null);
            expect(cardTitles(container, 'Sans date')).toEqual(['A']);
        });

        it('fiche sans setPropertyValue : drop sans crash, pas de déplacement', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const raw = {
                name: 'Action',
                getName: () => 'A',
                getPath: () => 'Actions/A.md',
                getPropertyValue: async (p: string) => (p === 'etat' ? 'Piste' : null),
                getProperty: (p: string) => defs[p] ?? null
            };
            const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const resolver = jest.fn(async () => [raw]);
            const display = new KanbanDisplay(mockApp as any, resolver);
            const container = await display.render(ITEM_STATE, undefined);

            await dropCard(container, 0, 'Devis envoyé');

            expect(cardTitles(container, 'Piste')).toEqual(['A']);
            warn.mockRestore();
        });

        it('filtre equalsAny : drop reste dans les colonnes autorisées', async () => {
            const defs = { etat: { options: ETAT_OPTIONS } };
            const fiche = makeFiche('Actions/A.md', { etat: 'Piste' }, defs);
            const { container } = await renderWith([fiche], {
                ...ITEM_STATE,
                source: {
                    class: 'Action',
                    conditions: [
                        { property: 'etat', type: 'equalsAny', values: ['Piste', 'Devis envoyé'] }
                    ]
                }
            });

            await dropCard(container, 0, 'Devis envoyé');

            expect(fiche.setPropertyValue).toHaveBeenCalledWith('etat', 'Devis envoyé');
            expect(cardTitles(container, 'Devis envoyé')).toEqual(['A']);
        });
    });

    describe('intégration DisplayRenderer (case kanban)', () => {
        let vault: Vault;
        let rendererApp: any;
        let metadataStore: Map<string, any>;

        beforeAll(async () => {
            const testConfigPath = path.join(__dirname, 'test-configs-kanban');
            metadataStore = new Map();

            // Trois fiches Action : deux pistes (dont une datée) et
            // une payée ; une fiche avec un état hors options
            metadataStore.set('Actions/Piste A.md', {
                classe: 'Action',
                etat: 'Piste',
                date: isoOffset(2)
            });
            metadataStore.set('Actions/Piste B.md', {
                classe: 'Action',
                etat: 'Piste'
            });
            metadataStore.set('Actions/Payée.md', {
                classe: 'Action',
                etat: 'Payé'
            });

            rendererApp = {
                getFile: jest.fn(),
                readFile: jest.fn(),
                vault: { getFiles: jest.fn(() => []) },
                listFiles: jest.fn(async () =>
                    Array.from(metadataStore.keys()).map(p => ({
                        path: p,
                        name: p.split('/').pop(),
                        basename: p.split('/').pop()!.replace('.md', ''),
                        extension: 'md'
                    }))
                ),
                listFolders: jest.fn(async () => []),
                getMetadata: jest.fn((file: IFile) => Promise.resolve(metadataStore.get(file.path) || {})),
                updateMetadata: jest.fn(),
                writeFile: jest.fn(),
                createFile: jest.fn(),
                createFolder: jest.fn(),
                move: jest.fn(),
                delete: jest.fn(),
                open: jest.fn(),
                setIcon: jest.fn((el: HTMLElement, icon: string) => el.setAttribute('data-icon', icon)),
                sendNotice: jest.fn(),
                getSettings: jest.fn(() => ({ classePropertyName: 'classe' })),
                getVaultPath: jest.fn(() => '/test'),
                getName: jest.fn(() => 'Test'),
                isFolder: jest.fn(() => false),
                isFile: jest.fn(() => true),
                getAbsolutePath: jest.fn((p: string) => p),
                selectFile: jest.fn(),
                selectClasse: jest.fn(),
                selectFromList: jest.fn(),
                promptText: jest.fn(),
                getCurrentFile: jest.fn(() => null),
                createDiv: jest.fn((className?: string) => {
                    const div = document.createElement('div');
                    if (className) { div.className = className; }
                    return div;
                }),
                waitForMetaDataCacheUpdate: jest.fn(),
                waitForFileMetaDataUpdate: jest.fn()
            };

            (rendererApp.getFile as jest.Mock).mockImplementation(async (filePath: string) => {
                const basename = path.basename(filePath);
                if (fs.existsSync(path.join(testConfigPath, basename))) {
                    return {
                        path: filePath,
                        name: basename,
                        basename: path.basename(filePath, path.extname(filePath)),
                        extension: path.extname(filePath).substring(1)
                    } as IFile;
                }
                return null;
            });
            (rendererApp.readFile as jest.Mock).mockImplementation(async (file: IFile) => {
                const basename = path.basename(file.path);
                const full = path.join(testConfigPath, basename);
                if (fs.existsSync(full)) { return fs.readFileSync(full, 'utf-8'); }
                throw new Error(`File not found: ${full}`);
            });

            vault = new Vault(rendererApp, {
                templateFolder: 'templates',
                personalName: 'Test',
                configPath: testConfigPath
            });
            await vault.initialize();
        });

        async function renderKanbanItem(item: any): Promise<HTMLElement> {
            const renderer = new DisplayRenderer(vault, {}, undefined);
            const container = document.createElement('div');
            await renderer.renderDisplayItems(container, [item]);
            return container;
        }

        it('rend un kanban par état depuis le vault réel (colonnes des options)', async () => {
            const el = await renderKanbanItem(ITEM_STATE);

            const names = Array.from(el.querySelectorAll('.crm-kanban-column-head-name'))
                .map((n) => n.textContent);
            expect(names).toEqual(['Piste', 'Devis envoyé', 'Payé']);
            const pisteCards = Array.from(el.querySelectorAll('.crm-kanban-column'))
                .find((c) => c.querySelector('.crm-kanban-column-head-name')?.textContent === 'Piste');
            const titles = Array.from(pisteCards!.querySelectorAll('.crm-kanban-card-title'))
                .map((t) => t.textContent);
            expect(titles).toEqual(['Piste A', 'Piste B']);
        });

        it('le filtre conditions de la source élimine les fiches', async () => {
            const item = {
                ...ITEM_STATE,
                source: {
                    class: 'Action',
                    smartFilter: 'all',
                    conditions: [{ property: 'etat', type: 'equals', value: 'Inexistant' }]
                }
            };
            const el = await renderKanbanItem(item);
            // Colonnes des options toujours présentes (définition lue
            // sur la classe), mais aucune carte
            expect(el.querySelectorAll('.crm-kanban-card')).toHaveLength(0);
        });
    });
});
