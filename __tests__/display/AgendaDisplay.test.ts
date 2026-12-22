/**
 * @jest-environment jsdom
 *
 * AgendaDisplay : widget agenda (mois / semaine / liste) dont les
 * événements sont soit des fiches (dateProperty sur la fiche), soit les
 * ENTRÉES d'une ObjectProperty de chaque fiche (ex : animations d'une
 * Action — une entrée = un événement).
 *
 * - extraction : une entrée ObjectProperty = un événement daté par sa
 *   sous-propriété dateProperty ; sans `property` sur la source, la
 *   fiche elle-même est l'événement
 * - couleur par option SelectProperty (var(--color-x) pour les noms de
 *   couleurs Obsidian), icône de la sous-propriété
 * - vue mois : grille 7 colonnes, premier jour de semaine issu de la
 *   locale (moment.localeData), jours hors mois grisés, maxEventsPerDay
 *   avec "+N de plus", navigation ‹ Aujourd'hui › SANS re-résoudre
 * - vue liste : groupée par jour, section "À planifier" (sans date)
 * - clic événement → ouvre la fiche (app.open)
 */

import { AgendaDisplay } from '../../src/display/AgendaDisplay';
import { Vault } from '../../src/vault/Vault';
import { File } from '../../src/vault/File';
import { DisplayRenderer } from '../../src/display/DisplayRenderer';
import { IApp, IFile } from '../../src/interfaces/IApp';
import path from 'path';
import fs from 'fs';

describe('AgendaDisplay - widget agenda', () => {
    let mockApp: any;

    /**
     * Fiche synthétique : getPropertyValue('animations') retourne les
     * entrées brutes, getProperty('animations') la définition avec ses
     * sous-propriétés (options de SelectProperty, icônes).
     */
    function makeFiche(filePath: string, entries: any[] | null, props: Record<string, any> = {}, propertyDefs: Record<string, any> = {}) {
        const name = filePath.split('/').pop()!.replace('.md', '');
        return {
            name: 'Action',
            getName: () => name,
            getPath: () => filePath,
            getPropertyValue: async (p: string) => {
                if (p === 'animations') { return entries; }
                return props[p] ?? null;
            },
            getProperty: (p: string) => {
                if (p === 'animations') {
                    return {
                        properties: {
                            date: { type: 'date' },
                            etat: {
                                type: 'select',
                                options: [
                                    { name: 'Confirmée', color: 'green' },
                                    { name: 'Annulée', color: 'black' }
                                ]
                            },
                            animation: { type: 'select', icon: 'zap' }
                        }
                    };
                }
                return propertyDefs[p] ?? null;
            }
        };
    }

    const ITEM: any = {
        type: 'agenda',
        title: 'Agenda des animations',
        defaultView: 'month',
        source: { class: 'Action', property: 'animations', smartFilter: 'all' },
        dateProperty: 'date',
        event: { title: '_fileName', color: 'etat', icon: 'animation' },
        listUndated: true
    };

    beforeEach(() => {
        // Locale : français + semaine commençant lundi (comme Obsidian FR)
        (globalThis as any).moment = {
            locale: () => 'fr',
            localeData: () => ({ firstDayOfWeek: () => 1 })
        };
        localStorage.clear();
        mockApp = { open: jest.fn(), setIcon: jest.fn() };
    });

    afterEach(() => {
        delete (globalThis as any).moment;
    });

    /** Rend l'item avec un résolveur de fiches contrôlé (synthétiques) */
    async function renderWith(fiches: any[], item: any = ITEM) {
        const resolver = jest.fn(async () => fiches);
        const display = new AgendaDisplay(mockApp as any, resolver);
        const container = await display.render(item, undefined);
        return { display, container, resolver };
    }

    /**
     * Navigue vers un mois cible : la vue mois démarre sur le mois
     * courant (la date réelle), les assertions portent sur des dates
     * fixes. Repart de « Aujourd'hui » avant de cliquer ‹ / › le bon
     * nombre de fois (le widget peut déjà être sur un autre mois).
     */
    function gotoMonth(container: HTMLElement, year: number, monthIndex: number) {
        (container.querySelector('.crm-agenda-today') as HTMLElement).click();
        const now = new Date();
        const diff = (year - now.getFullYear()) * 12 + (monthIndex - now.getMonth());
        const selector = diff >= 0 ? '.crm-agenda-next' : '.crm-agenda-prev';
        for (let i = 0; i < Math.abs(diff); i++) {
            (container.querySelector(selector) as HTMLElement).click();
        }
    }

    describe('extraction des événements', () => {
        it('une entrée ObjectProperty = un événement, daté par sa sous-propriété', async () => {
            const fiche = makeFiche('Actions/Action A.md', [
                { date: '2026-02-12', etat: 'Confirmée', animation: 'Atelier energie' },
                { date: '2026-03-05', etat: 'Confirmée' },
                { date: '2026-02-12', etat: 'Annulée' }
            ]);
            const { container } = await renderWith([fiche]);
            gotoMonth(container, 2026, 1);

            const day12 = container.querySelector('.crm-agenda-day[data-date="2026-02-12"]');
            expect(day12).not.toBeNull();
            expect(day12!.querySelectorAll('.crm-agenda-event')).toHaveLength(2);

            // Le 5 mars est dans la grille du mois de mars
            gotoMonth(container, 2026, 2);
            const day05 = container.querySelector('.crm-agenda-day[data-date="2026-03-05"]');
            expect(day05).not.toBeNull();
            expect(day05!.querySelectorAll('.crm-agenda-event')).toHaveLength(1);
        });

        it('les fiches sans entrée ne produisent aucun événement', async () => {
            const empty = makeFiche('Actions/Sans animations.md', []);
            const none = makeFiche('Actions/Pas de champ.md', null);
            const { container } = await renderWith([empty, none]);
            expect(container.querySelectorAll('.crm-agenda-event')).toHaveLength(0);
        });

        it('sans property sur la source : la fiche est l\'événement (dateProperty de la fiche)', async () => {
            const fiche = makeFiche('Actions/Action B.md', null, { date: '2026-02-20' });
            const item = {
                ...ITEM,
                source: { class: 'Action', smartFilter: 'all' },
                dateProperty: 'date'
            };
            const { container } = await renderWith([fiche], item);
            gotoMonth(container, 2026, 1);

            const day20 = container.querySelector('.crm-agenda-day[data-date="2026-02-20"]');
            expect(day20).not.toBeNull();
            expect(day20!.querySelectorAll('.crm-agenda-event')).toHaveLength(1);
        });
    });

    describe('rendu des événements', () => {
        it('couleur de l\'option SelectProperty : var(--color-x) pour un nom Obsidian', async () => {
            const fiche = makeFiche('Actions/Action A.md', [
                { date: '2026-02-12', etat: 'Confirmée' },
                { date: '2026-02-13', etat: 'Annulée' },
                { date: '2026-02-14', etat: 'Inconnue' }
            ]);
            const { container } = await renderWith([fiche]);
            gotoMonth(container, 2026, 1);

            const chip12 = container.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event') as HTMLElement;
            const chip13 = container.querySelector('.crm-agenda-day[data-date="2026-02-13"] .crm-agenda-event') as HTMLElement;
            const chip14 = container.querySelector('.crm-agenda-day[data-date="2026-02-14"] .crm-agenda-event') as HTMLElement;

            expect(chip12.style.getPropertyValue('--crm-agenda-color')).toBe('var(--color-green)');
            expect(chip13.style.getPropertyValue('--crm-agenda-color')).toBe('var(--color-black)');
            // Valeur sans option : pas de couleur personnalisée
            expect(chip14.style.getPropertyValue('--crm-agenda-color')).toBe('');
        });

        it('color: parent.etat = couleur de la propriété de la FICHE (mode entrées)', async () => {
            // event.color: "parent.etat" -> l'état de l'ACTION (Devis signé,
            // orange), pas celui de l'entrée d'animation (Confirmée, green).
            const fiche = makeFiche(
                'Actions/Action A.md',
                [{ date: '2026-02-12', etat: 'Confirmée' }],
                { etat: 'Devis signé' },
                { etat: { options: [{ name: 'Devis signé', color: 'orange' }] } }
            );
            const { container } = await renderWith([fiche], { ...ITEM, event: { color: 'parent.etat' } });
            gotoMonth(container, 2026, 1);

            const chip = container.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event') as HTMLElement;
            expect(chip.style.getPropertyValue('--crm-agenda-color')).toBe('var(--color-orange)');
        });

        it('color: parent.<prop> sans valeur sur la fiche = pas de couleur', async () => {
            const fiche = makeFiche('Actions/Action A.md', [{ date: '2026-02-12', etat: 'Confirmée' }]);
            const { container } = await renderWith([fiche], { ...ITEM, event: { color: 'parent.etat' } });
            gotoMonth(container, 2026, 1);

            const chip = container.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event') as HTMLElement;
            expect(chip.style.getPropertyValue('--crm-agenda-color')).toBe('');
        });

        it('titre de l\'événement = nom de la fiche (_fileName)', async () => {
            const fiche = makeFiche('Actions/Atelier Dolomieu.md', [
                { date: '2026-02-12', etat: 'Confirmée' }
            ]);
            const { container } = await renderWith([fiche]);
            gotoMonth(container, 2026, 1);
            const chip = container.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event') as HTMLElement;
            expect(chip.textContent).toContain('Atelier Dolomieu');
        });

        it('titre = lien FileProperty : alias affiché (wikilink quoté, non quoté, sans crochets)', async () => {
            // event.title: interlocuteur (FileProperty [[Léo]])
            // Trois formats de stockage du même lien :
            const quoted = makeFiche(
                'Actions/A.md',
                [{ date: '2026-02-12', etat: 'Confirmée' }],
                { interlocuteur: '[[Pers/Léo.md|Léo]]' }
            );
            // Wikilink NON quoté dans le frontmatter : YAML le parse
            // en tableau imbriqué ([[a|b]] -> [["a|b"]])
            const unquoted = makeFiche(
                'Actions/B.md',
                [{ date: '2026-02-13', etat: 'Confirmée' }],
                { interlocuteur: [['Pers/Léo.md|Léo']] }
            );
            const bracketless = makeFiche(
                'Actions/C.md',
                [{ date: '2026-02-14', etat: 'Confirmée' }],
                { interlocuteur: 'Léo.md|Léo' }
            );
            const { container } = await renderWith([quoted, unquoted, bracketless], {
                ...ITEM,
                event: { title: 'interlocuteur', color: 'etat' }
            });
            gotoMonth(container, 2026, 1);
            const chips = container.querySelectorAll('.crm-agenda-event');
            for (const chip of Array.from(chips)) {
                expect(chip.textContent).toBe('Léo');
            }
            expect(chips).toHaveLength(3);
        });

        it('titre = propriété de la FICHE (formula) quand l\'entrée ne l\'a pas', async () => {
            // event.title: nom → FormulaProperty "nom" de l'Action
            // (nom de fichier épuré du préfixe "date - Action - ").
            // Une formule n'est JAMAIS dans les métadonnées : la valeur
            // vient de property.read(fiche), comme les colonnes de table.
            const fiche = makeFiche(
                'Actions/2026-02-12 - Action - Marché de Noël.md',
                [{ date: '2026-02-12', etat: 'Confirmée' }],
                {}, // rien dans les métadonnées
                { nom: { read: async () => 'Marché de Noël' } }
            );
            const { container } = await renderWith([fiche], { ...ITEM, event: { title: 'nom', color: 'etat' } });
            gotoMonth(container, 2026, 1);
            const chip = container.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event') as HTMLElement;
            expect(chip.textContent).toContain('Marché de Noël');
            expect(chip.textContent).not.toContain('Action -');
        });

        it('clic sur un événement ouvre la fiche (app.open)', async () => {
            const fiche = makeFiche('Actions/Action A.md', [
                { date: '2026-02-12', etat: 'Confirmée' }
            ]);
            const { container } = await renderWith([fiche]);
            gotoMonth(container, 2026, 1);
            const chip = container.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event') as HTMLElement;
            chip.click();
            expect(mockApp.open).toHaveBeenCalledWith('Actions/Action A.md', false);
        });
    });

    describe('vue mois', () => {
        it('grille 7 colonnes, semaine commençant lundi (locale), jours hors mois grisés', async () => {
            const fiche = makeFiche('Actions/Action A.md', [{ date: '2026-02-12', etat: 'Confirmée' }]);
            const { container } = await renderWith([fiche]);
            gotoMonth(container, 2026, 1);

            const grid = container.querySelector('.crm-agenda-month-grid');
            expect(grid).not.toBeNull();
            const weeks = grid!.querySelectorAll('.crm-agenda-week');
            expect(weeks.length).toBeGreaterThanOrEqual(4);
            // Chaque semaine a 7 colonnes
            expect(weeks[0].querySelectorAll('.crm-agenda-day')).toHaveLength(7);

            // Février 2026 commence un dimanche : la première cellule
            // (lundi) est le 31 janvier, grisée
            const firstCell = weeks[0].querySelector('.crm-agenda-day') as HTMLElement;
            expect(firstCell.dataset.date).toBe('2026-01-26');
            expect(firstCell.classList.contains('crm-agenda-day-out')).toBe(true);
            // Le 1er février est un dimanche : 7e cellule de la première semaine
            const firstFebruary = weeks[0].querySelectorAll('.crm-agenda-day')[6] as HTMLElement;
            expect(firstFebruary.dataset.date).toBe('2026-02-01');
            expect(firstFebruary.classList.contains('crm-agenda-day-out')).toBe(false);
        });

        it('maxEventsPerDay : N pastilles puis "+X de plus"', async () => {
            const entries = [1, 2, 3, 4, 5].map(i => ({ date: '2026-02-12', etat: 'Confirmée', animation: `Atelier ${i}` }));
            const fiche = makeFiche('Actions/Grosse journée.md', entries);
            const { container } = await renderWith([fiche], { ...ITEM, maxEventsPerDay: 2 });
            gotoMonth(container, 2026, 1);

            const day = container.querySelector('.crm-agenda-day[data-date="2026-02-12"]')!;
            expect(day.querySelectorAll('.crm-agenda-event')).toHaveLength(2);
            const more = day.querySelector('.crm-agenda-more') as HTMLElement;
            expect(more).not.toBeNull();
            expect(more.textContent).toContain('+3');
        });

        it('navigation ‹ Aujourd\'hui › : changement de mois sans re-résoudre les fiches', async () => {
            const fiche = makeFiche('Actions/Action A.md', [{ date: '2026-02-12', etat: 'Confirmée' }]);
            const { container, resolver } = await renderWith([fiche]);

            const title = () => container.querySelector('.crm-agenda-title-month')!.textContent;
            // Noms relatifs au mois réel courant (le test doit rester
            // valide quel que soit le jour où il tourne)
            const now = new Date();
            const monthName = (offset: number) => new Intl.DateTimeFormat('fr', { month: 'long' })
                .format(new Date(now.getFullYear(), now.getMonth() + offset, 1));

            (container.querySelector('.crm-agenda-next') as HTMLElement).click();
            expect(title()).toContain(monthName(1));
            // L'événement de février 2026 n'apparaît que si le mois
            // suivant est février (aujourd'hui = janvier 2026)
            expect(container.querySelectorAll('.crm-agenda-event').length).toBe(
                now.getMonth() === 0 ? 1 : 0
            );

            (container.querySelector('.crm-agenda-today') as HTMLElement).click();
            expect(title()).toContain(monthName(0));

            (container.querySelector('.crm-agenda-prev') as HTMLElement).click();
            expect(title()).toContain(monthName(-1));

            // Aucune re-résolution : les fiches sont chargées une seule fois
            expect(resolver).toHaveBeenCalledTimes(1);
        });
    });

    describe('vue liste', () => {
        it('groupée par jour (en-tête de date), événements sans date en "À planifier"', async () => {
            const fiche = makeFiche('Actions/Action A.md', [
                { date: '2026-02-12', etat: 'Confirmée' },
                { date: '2026-02-12', etat: 'Annulée' },
                { date: '2026-02-13', etat: 'Confirmée' },
                { etat: 'Confirmée' }
            ]);
            const { container } = await renderWith([fiche]);
            // La vue par défaut est "month" : basculer en liste
            (container.querySelector('.crm-agenda-view[data-view="list"]') as HTMLElement).click();

            const list = container.querySelector('.crm-agenda-list');
            expect(list).not.toBeNull();

            const groups = list!.querySelectorAll('.crm-agenda-day-group');
            expect(groups).toHaveLength(2);
            const firstHeader = groups[0].querySelector('.crm-agenda-day-header')!.textContent;
            expect(firstHeader).toContain('12');
            expect(groups[0].querySelectorAll('.crm-agenda-event')).toHaveLength(2);

            const undated = list!.querySelector('.crm-agenda-undated');
            expect(undated).not.toBeNull();
            expect(undated!.querySelectorAll('.crm-agenda-event')).toHaveLength(1);
        });

        it('listUndated false : la section "À planifier" n\'apparaît pas', async () => {
            const fiche = makeFiche('Actions/Action A.md', [
                { date: '2026-02-12', etat: 'Confirmée' },
                { etat: 'Confirmée' }
            ]);
            const { container } = await renderWith([fiche], { ...ITEM, listUndated: false });
            (container.querySelector('.crm-agenda-view[data-view="list"]') as HTMLElement).click();
            expect(container.querySelector('.crm-agenda-list')).not.toBeNull();
            expect(container.querySelector('.crm-agenda-undated')).toBeNull();
        });
    });

    describe('sélecteur de vue', () => {
        it('les vues configurées ont un bouton, actif par défaut selon defaultView', async () => {
            const fiche = makeFiche('Actions/Action A.md', [{ date: '2026-02-12', etat: 'Confirmée' }]);
            const { container } = await renderWith([fiche], { ...ITEM, views: ['month', 'list'] });

            const buttons = container.querySelectorAll('.crm-agenda-view');
            expect(buttons).toHaveLength(2);
            const monthBtn = buttons[0] as HTMLElement;
            expect(monthBtn.dataset.view).toBe('month');
            expect(monthBtn.classList.contains('crm-agenda-view-active')).toBe(true);
        });

        it('le changement de vue re-rend localement et persiste le choix', async () => {
            const fiche = makeFiche('Actions/Action A.md', [{ date: '2026-02-12', etat: 'Confirmée' }]);
            const { container, resolver } = await renderWith([fiche]);

            const listBtn = Array.from(container.querySelectorAll('.crm-agenda-view'))
                .find(b => (b as HTMLElement).dataset.view === 'list') as HTMLElement;
            listBtn.click();

            expect(container.querySelector('.crm-agenda-list')).not.toBeNull();
            expect(localStorage.getItem('crm-agenda-view')).toBe('list');
            // Toujours une seule résolution des fiches
            expect(resolver).toHaveBeenCalledTimes(1);
        });
    });

    describe('intégration DisplayRenderer (case agenda)', () => {
        let vault: Vault;
        let rendererApp: any;
        let metadataStore: Map<string, any>;

        beforeAll(async () => {
            const testConfigPath = path.join(__dirname, 'test-configs-agenda');
            metadataStore = new Map();

            // Deux fiches Action : l'une avec deux animations datées
            // (dont une annulée), l'autre sans animations
            metadataStore.set('Actions/Atelier Dolomieu.md', {
                classe: 'Action',
                etat: 'Devis signé',
                animations: [
                    { date: '2026-02-12', etat: 'Confirmée', animation: 'Atelier energie' },
                    { date: '2026-02-13', etat: 'Annulée' }
                ]
            });
            metadataStore.set('Actions/Sans animations.md', {
                classe: 'Action',
                etat: 'Devis signé'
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

        async function renderAgendaItem(item: any): Promise<HTMLElement> {
            const renderer = new DisplayRenderer(vault, {}, undefined);
            const container = document.createElement('div');
            await renderer.renderDisplayItems(container, [item]);
            return container;
        }

        it('rend un agenda depuis une source par entrées (vault réel)', async () => {
            const el = await renderAgendaItem(ITEM);
            gotoMonth(el, 2026, 1);
            const day12 = el.querySelector('.crm-agenda-day[data-date="2026-02-12"] .crm-agenda-event');
            const day13 = el.querySelector('.crm-agenda-day[data-date="2026-02-13"] .crm-agenda-event');
            expect(day12).not.toBeNull();
            expect(day13).not.toBeNull();
            expect(day12!.textContent).toContain('Atelier Dolomieu');
        });

        it('le filtre groups de la source élimine les fiches (et leurs événements)', async () => {
            const item = {
                ...ITEM,
                source: {
                    class: 'Action',
                    property: 'animations',
                    smartFilter: 'all',
                    groups: [{
                        operator: 'AND',
                        conditions: [{ property: 'etat', type: 'equals', value: 'Réalisé' }]
                    }]
                }
            };
            const el = await renderAgendaItem(item);
            // Les deux fiches ont etat "Devis signé" : tout est filtré
            expect(el.querySelectorAll('.crm-agenda-event')).toHaveLength(0);
        });
    });
});
