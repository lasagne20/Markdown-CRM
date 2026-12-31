/**
 * Tests du display item « dataTable » : table d'entrées JSON (section
 * data d'une classe) attachées à la fiche courante par leur champ
 * "parent" — pas des fichiers md.
 *
 * - filtre sur parent == nom de la fiche courante
 * - les entrées ayant déjà une fiche (getFromLink trouve) sont omises
 * - rendu distinct : badge « Données », lignes, bouton « Créer la fiche »
 * - le bouton crée la fiche via createInstanceFromDataObject puis
 *   demande un refresh display
 * - aucune entrée correspondante → item non rendu (null)
 */

import { Vault } from '../../src/vault/Vault';
import { File } from '../../src/vault/File';
import { DisplayRenderer } from '../../src/display/DisplayRenderer';
import { IApp, IFile } from '../../src/interfaces/IApp';
import path from 'path';
import fs from 'fs';

describe('DisplayRenderer - dataTable (entrées de données)', () => {
    let vault: Vault;
    let mockApp: any;
    let metadataStore: Map<string, any>;

    const FILE_PATH = 'Communes/38110 - Dolomieu.md';

    const ITEM = {
        type: 'dataTable',
        title: 'Centres de loisirs',
        source: { class: 'CentreDeLoisirs' },
        columns: [
            { name: 'Nom', propertyName: 'nom' },
            { name: 'Adresse', propertyName: 'adresse' },
            { name: 'Email', propertyName: 'email' },
            { name: 'Téléphone', propertyName: 'telephone' }
        ]
    };

    beforeAll(async () => {
        const testConfigPath = path.join(__dirname, 'test-configs-datatable');
        metadataStore = new Map();

        metadataStore.set(FILE_PATH, {
            classe: 'Commune',
            nom: '38110 - Dolomieu'
        });

        mockApp = {
            getFile: jest.fn(),
            readFile: jest.fn(),
            vault: { getFiles: jest.fn(() => []) },
            createFile: jest.fn().mockImplementation(async (filePath: string) => ({
                path: filePath,
                basename: path.basename(filePath, path.extname(filePath)),
                extension: path.extname(filePath).substring(1)
            })),
            writeFile: jest.fn(),
            createFolder: jest.fn(),
            move: jest.fn().mockResolvedValue(undefined),
            deleteFile: jest.fn(),
            getTemplateContent: jest.fn().mockResolvedValue(''),
            getSettings: jest.fn(() => ({ classePropertyName: 'classe' })),
            listFiles: jest.fn().mockResolvedValue([]),
            isFolder: jest.fn(() => false),
            needDisplayRefresh: jest.fn(),
            open: jest.fn(),
            selectFile: jest.fn(),
            selectFromList: jest.fn(),
            promptText: jest.fn().mockResolvedValue(null),
            setIcon: jest.fn(),
            sendNotice: jest.fn(),
            getCurrentFile: jest.fn().mockReturnValue({ path: FILE_PATH }),
            createDiv: jest.fn((className?: string) => {
                const div = document.createElement('div');
                if (className) div.className = className;
                return div;
            }),
            getMetadata: jest.fn((file: IFile) => Promise.resolve(metadataStore.get(file.path) || {})),
            updateMetadata: jest.fn((file: IFile, metadata: any) => {
                metadataStore.set(file.path, metadata);
                return Promise.resolve();
            })
        };

        (mockApp.getFile as jest.Mock).mockImplementation(async (filePath: string) => {
            const basename = path.basename(filePath);
            const fullPath = path.join(testConfigPath, basename);
            if (fs.existsSync(fullPath)) {
                return {
                    path: filePath,
                    basename: path.basename(filePath, path.extname(filePath)),
                    extension: path.extname(filePath).substring(1),
                    name: path.basename(filePath)
                } as IFile;
            }
            return null;
        });

        (mockApp.readFile as jest.Mock).mockImplementation(async (file: IFile) => {
            const basename = path.basename(file.path);
            const fullPath = path.join(testConfigPath, basename);
            if (fs.existsSync(fullPath)) {
                return fs.readFileSync(fullPath, 'utf-8');
            }
            throw new Error(`File not found: ${fullPath}`);
        });

        vault = new Vault(mockApp, {
            templateFolder: 'templates',
            personalName: 'TestUser',
            configPath: testConfigPath
        });
    });

    /** Le vault considère qu'une fiche existe déjà pour ce nom. */
    function mockExistingFiche(existingNom: string | null): void {
        jest.spyOn(vault, 'getFromLink').mockImplementation(async (link: string) => {
            const nom = link.replace(/^\[\[|\]\]$/g, '');
            return nom === existingNom ? ({ getFile: () => null } as any) : null;
        });
    }

    async function renderFor(nom: string, item: any = ITEM, setupInstance?: (instance: any) => void): Promise<HTMLElement | null> {
        // Chemin cohérent avec le nom (une fiche réelle a toujours un
        // basename de chemin == son nom : les comparaisons de liens
        // [[...]] matchent par basename)
        const filePath = `Communes/${nom}.md`;
        metadataStore.set(filePath, { classe: 'Commune', nom });
        const factory = vault.getDynamicClassFactory()!;
        const CommuneClass = await factory.getClass('Commune');
        const fileInstance = new File(vault, {
            path: filePath,
            name: `${nom}.md`,
            basename: nom,
            extension: 'md'
        } as any);
        const instance = new CommuneClass(vault, fileInstance);
        if (setupInstance) { setupInstance(instance); }
        const renderer = new DisplayRenderer(vault, (CommuneClass as any).Properties || {}, instance);
        const container = document.createElement('div');
        await renderer.renderDisplayItems(container, [item]);
        const rendered = container.querySelector('.crm-data-table-container');
        return rendered ? rendered as HTMLElement : null;
    }

    it('affiche les entrées de la fiche courante, avec badge Données', async () => {
        mockExistingFiche('Centre déjà créé');
        const el = await renderFor('38110 - Dolomieu');
        expect(el).not.toBeNull();

        // Badge « Données » dans le titre
        const badge = el!.querySelector('.crm-data-badge');
        expect(badge?.textContent).toBe('Données');

        // Une seule ligne : « Centre déjà créé » a une fiche, l'autre
        // commune est filtrée par parent
        const rows = el!.querySelectorAll('.crm-data-row');
        expect(rows.length).toBe(1);
        expect(rows[0].textContent).toContain('Centre de loisirs Intercommunal de Dolomieu');
        expect(rows[0].textContent).toContain('loisirs.dolomieu@valsdudauphine.fr');
    });

    it('ne rend rien quand aucune entrée ne correspond', async () => {
        mockExistingFiche(null);
        const el = await renderFor('38150 - Vernioz');
        expect(el).toBeNull();
    });

    it('le bouton Créer la fiche crée via createInstanceFromDataObject puis ouvre la fiche', async () => {
        mockExistingFiche('Centre déjà créé');
        const el = await renderFor('38110 - Dolomieu');
        expect(el).not.toBeNull();

        const factory = vault.getDynamicClassFactory()!;
        const createdPath = 'Instits/38110 - Dolomieu/Centre de loisirs Intercommunal de Dolomieu.md';
        const createSpy = jest.spyOn(factory, 'createInstanceFromDataObject')
            .mockResolvedValue({
                getFile: () => ({ getPath: () => createdPath })
            } as any);

        const button = el!.querySelector('.crm-data-create-btn') as HTMLButtonElement;
        expect(button).not.toBeNull();
        expect(button.textContent).toContain('Créer la fiche');

        button.click();
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(createSpy).toHaveBeenCalledTimes(1);
        const args = createSpy.mock.calls[0];
        expect(args[0]).toBe('CentreDeLoisirs');
        expect(args[1].nom).toBe('Centre de loisirs Intercommunal de Dolomieu');
        expect(args[2]).toBe(vault);
        // La fiche créée est ouverte (chemin retourné par l'instance)
        expect(mockApp.open).toHaveBeenCalledWith(createdPath);
        expect(mockApp.needDisplayRefresh).toHaveBeenCalled();

        createSpy.mockRestore();
    });

    it('le bouton Fusionner propose les institutions de la commune et remplit les champs vides', async () => {
        mockExistingFiche('Centre déjà créé');
        // Fiche cible : institution enfant de la commune (nom différent de la donnée)
        const targetPath = 'Instits/Centre de loisirs valencin.md';
        metadataStore.set(targetPath, {
            classe: 'Institution',
            nom: 'Centre de loisirs valencin',
            telephone: '04 72 00 00 00'
        });
        const targetChild = {
            getClassName: () => 'Institution',
            getName: () => 'Centre de loisirs valencin',
            getFile: () => ({ path: targetPath }),
            getPropertyValue: async () => null
        };
        const el = await renderFor('38110 - Dolomieu', ITEM, (instance: any) => {
            instance.findChildren = async () => [targetChild];
        });
        expect(el).not.toBeNull();

        (mockApp.selectFromList as jest.Mock).mockResolvedValue({
            name: 'Centre de loisirs valencin',
            file: { path: targetPath }
        });

        const mergeButton = el!.querySelector('.crm-data-merge-btn') as HTMLButtonElement;
        expect(mergeButton).not.toBeNull();
        mergeButton.click();
        await new Promise((resolve) => setTimeout(resolve, 50));

        // Le picker ne propose QUE les institutions enfants de la commune
        const pickerArgs = (mockApp.selectFromList as jest.Mock).mock.calls[0];
        expect(pickerArgs[0]).toEqual([{ name: 'Centre de loisirs valencin', file: { path: targetPath } }]);
        expect(pickerArgs[1].multiple).toBe(false);
        expect(pickerArgs[1].title).toContain('Centre de loisirs Intercommunal de Dolomieu');

        const merged = metadataStore.get(targetPath);
        // Champs vides remplis depuis la donnée
        expect(merged.email).toBe('loisirs.dolomieu@valsdudauphine.fr');
        expect(merged.adresse).toBe('Rue du Stade, 38110 Dolomieu');
        // Champs existants préservés (les valeurs saisies priment)
        expect(merged.telephone).toBe('04 72 00 00 00');
        // Marqueur : l'entrée est consommée par cette fiche
        expect(merged.dataMerged).toEqual(['Centre de loisirs Intercommunal de Dolomieu']);
        // type vide -> rempli depuis la donnée
        expect(merged.type).toBe('Centre de loisirs');
        // Feedback visible
        expect(mockApp.sendNotice).toHaveBeenCalledWith(expect.stringContaining('Fusion OK'));
        expect(mockApp.needDisplayRefresh).toHaveBeenCalled();
        // La fiche fusionnée est ouverte
        expect(mockApp.open).toHaveBeenCalledWith(targetPath);
    });

    it('le renommage est proposé (prérempli avec le nom ACTUEL de la fiche) et renomme la fiche', async () => {
        mockExistingFiche('Centre déjà créé');
        const targetPath = 'Instits/Centre de loisirs valencin.md';
        metadataStore.set(targetPath, {
            classe: 'Institution',
            nom: 'Centre de loisirs valencin'
        });
        const targetChild = {
            getClassName: () => 'Institution',
            getName: () => 'Centre de loisirs valencin',
            getFile: () => ({ path: targetPath }),
            getPropertyValue: async () => null
        };
        const el = await renderFor('38110 - Dolomieu', ITEM, (instance: any) => {
            instance.findChildren = async () => [targetChild];
        });
        expect(el).not.toBeNull();

        // L'utilisateur valide le nom de la donnée proposé
        (mockApp.promptText as jest.Mock).mockResolvedValue('Centre de loisirs Intercommunal de Dolomieu');
        (mockApp.selectFromList as jest.Mock).mockResolvedValue({
            name: 'Centre de loisirs valencin',
            file: { path: targetPath }
        });

        const mergeButton = el!.querySelector('.crm-data-merge-btn') as HTMLButtonElement;
        mergeButton.click();
        await new Promise((resolve) => setTimeout(resolve, 50));

        // Prompt prérempli avec le nom ACTUEL de la fiche : l'existant
        // prime sur la donnée, OK tel quel = garder le nom actuel
        const promptArgs = (mockApp.promptText as jest.Mock).mock.calls[0][0];
        expect(promptArgs.value).toBe('Centre de loisirs valencin');
        // La fiche est renommée (même dossier, nouveau nom)
        expect(mockApp.move).toHaveBeenCalledWith(
            expect.objectContaining({ path: targetPath }),
            'Instits/Centre de loisirs Intercommunal de Dolomieu.md'
        );
        expect(mockApp.needDisplayRefresh).toHaveBeenCalled();
    });

    it('repli : un picker qui ne renvoie pas de fichier est résolu par nom via le vault', async () => {
        mockExistingFiche('Centre déjà créé');
        const targetPath = 'Instits/Centre de loisirs valencin.md';
        metadataStore.set(targetPath, {
            classe: 'Institution',
            nom: 'Centre de loisirs valencin'
        });
        const targetChild = {
            getClassName: () => 'Institution',
            getName: () => 'Centre de loisirs valencin',
            getFile: () => ({ path: targetPath }),
            getPropertyValue: async () => null
        };
        const el = await renderFor('38110 - Dolomieu', ITEM, (instance: any) => {
            instance.findChildren = async () => [targetChild];
        });
        expect(el).not.toBeNull();

        // Le picker ne renvoie que le nom, pas de fichier (cas dégradé)
        (mockApp.selectFromList as jest.Mock).mockResolvedValue({
            name: 'Centre de loisirs valencin'
        });
        // Le vault résout la fiche cible par son nom
        jest.spyOn(vault, 'getFromLink').mockImplementation(async (link: string) => {
            const nom = link.replace(/^\[\[|\]\]$/g, '');
            if (nom === 'Centre déjà créé') { return ({ getFile: () => null } as any); }
            if (nom === 'Centre de loisirs valencin') {
                return ({ getFile: () => ({ path: targetPath }) } as any);
            }
            return null;
        });

        const mergeButton = el!.querySelector('.crm-data-merge-btn') as HTMLButtonElement;
        mergeButton.click();
        await new Promise((resolve) => setTimeout(resolve, 50));

        // La fusion a bien eu lieu sur la fiche résolue par nom
        const merged = metadataStore.get(targetPath);
        expect(merged.dataMerged).toEqual(['Centre de loisirs Intercommunal de Dolomieu']);
        expect(mockApp.sendNotice).toHaveBeenCalledWith(expect.stringContaining('Fusion OK'));
        expect(mockApp.needDisplayRefresh).toHaveBeenCalled();
    });

    it('une entrée marquée dataMerged sur une fiche enfant n\'est plus proposée', async () => {
        // La 2e entrée a déjà une fiche à son nom, la 1re est marquée
        // dataMerged sur une fiche enfant : aucune ligne à afficher
        mockExistingFiche('Centre déjà créé');
        const el = await renderFor('38110 - Dolomieu', ITEM, (instance: any) => {
            instance.findChildren = async () => [{
                getPropertyValue: async (prop: string) =>
                    prop === 'dataMerged'
                        ? ['Centre de loisirs Intercommunal de Dolomieu']
                        : null
            }];
        });
        expect(el).toBeNull();
    });

    it('colonnes : un chemin dans l entrée (postes[1].poste) est résolu', async () => {
        // Élus de la commune : data de la classe Commune (elus-mini.json).
        // "fonction" est un champ plat d'affichage ; postes[1].poste lit
        // le poste TE 38 du délégué (le maire n'en a qu'un : cellule vide)
        mockExistingFiche(null);
        const elusItem = {
            type: 'dataTable',
            title: 'Élus te38',
            source: { class: 'Commune' },
            columns: [
                { name: 'Nom', propertyName: 'nom' },
                { name: 'Fonction', propertyName: 'fonction' },
                { name: 'TE 38', propertyName: 'postes[1].poste' }
            ]
        };
        const el = await renderFor('38110 - Dolomieu', elusItem);
        expect(el).not.toBeNull();

        const rows = el!.querySelectorAll('.crm-data-row');
        expect(rows.length).toBe(2);
        // Tri alphabétique : Claude Dupont avant Jean Martin
        expect(rows[0].textContent).toContain('Claude Dupont');
        expect(rows[0].textContent).toContain('Délégué de territoire');
        expect(rows[1].textContent).toContain('Jean Martin');
        expect(rows[1].textContent).toContain('Maire');
    });

    it('source.conditions filtre les entrées (remplace le filtre parent)', async () => {
        // Seuls les délégués : un poste institution == [[TE 38]] dans
        // l'entrée (plucking des postes) — le maire n'en a pas
        mockExistingFiche(null);
        const deleguesItem = {
            type: 'dataTable',
            title: 'Élus te38',
            source: {
                class: 'Commune',
                conditions: [
                    { property: 'postes.institution', type: 'contains', value: '[[TE 38]]' }
                ]
            },
            columns: [{ name: 'Nom', propertyName: 'nom' }]
        };
        const el = await renderFor('38110 - Dolomieu', deleguesItem);
        expect(el).not.toBeNull();

        const rows = el!.querySelectorAll('.crm-data-row');
        expect(rows.length).toBe(1);
        expect(rows[0].textContent).toContain('Claude Dupont');
    });

    it('source.conditions remplace le filtre parent (comparaison littérale)', async () => {
        mockExistingFiche(null);
        const scopedItem = {
            type: 'dataTable',
            title: 'Élus',
            source: {
                class: 'Commune',
                conditions: [
                    // "parent" est un champ texte (pas un lien) : le
                    // mot-clé current ne s'applique qu'aux valeurs
                    // [[lien]] — on filtre sur un champ littéral, la
                    // condition remplace le filtre parent (fiche
                    // indépendante : les maires apparaissent partout)
                    { property: 'fonction', type: 'equals', value: 'Maire' }
                ]
            },
            columns: [{ name: 'Nom', propertyName: 'nom' }]
        };
        const el = await renderFor('38540 - Valencin', scopedItem);
        expect(el).not.toBeNull();
        const rows = el!.querySelectorAll('.crm-data-row');
        expect(rows.length).toBe(1);
        expect(rows[0].textContent).toContain('Jean Martin');
    });

    it('source.conditions : contains current sur les postes (liens [[...]])', async () => {
        // Même mécanisme que l'onglet Délégués de TE 38 : les institutions
        // des postes sont des [[liens]], le mot-clé current s'applique
        mockExistingFiche(null);
        const currentPosteItem = {
            type: 'dataTable',
            title: 'Élus',
            source: {
                class: 'Commune',
                conditions: [
                    { property: 'postes.institution', type: 'contains', value: 'current' }
                ]
            },
            columns: [{ name: 'Nom', propertyName: 'nom' }]
        };
        // Fiche Dolomieu : les deux entrées ont un poste [[38110 - Dolomieu]]
        const el = await renderFor('38110 - Dolomieu', currentPosteItem);
        expect(el).not.toBeNull();
        expect(el!.querySelectorAll('.crm-data-row').length).toBe(2);
        // Fiche Valencin : aucune entrée n'a de poste sur elle
        const elOther = await renderFor('38540 - Valencin', currentPosteItem);
        expect(elOther).toBeNull();
    });
});
