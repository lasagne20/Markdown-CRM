import { Vault } from '../../src/vault/Vault';
import { Classe } from '../../src/vault/Classe';
import { File } from '../../src/vault/File';
import { IApp, IFile, IFolder } from '../../src/interfaces/IApp';
import { FileProperty } from '../../src/properties/FileProperty';
import { ObjectProperty } from '../../src/properties/ObjectProperty';

/**
 * Reproduit le bug du "Rafraichir l'objet" sur un fichier mal placé :
 * quand le dossier de destination existe déjà (reliquat d'un ancien
 * rangement — typiquement un dossier vide resté après un déplacement),
 * Obsidian refuse le renommage du dossier et updateParentFolder avalait
 * l'erreur : rien ne se passait, sans message.
 */
describe('Classe - Rafraichir un objet dont le dossier destination existe déjà', () => {
    let mockApp: IApp;
    let vault: Vault;
    let files: Map<string, IFile>;
    let folders: Map<string, IFolder>;
    let metadata: Map<string, Record<string, any>>;

    class TestClasse extends Classe {
        static override parentPropertyName = 'parent';
        static override parentFolderName = 'Instits';

        static override create(vault: Vault): TestClasse {
            return new TestClasse(vault);
        }
    }

    function makeFile(path: string): IFile {
        const name = path.split('/').pop() || '';
        return { path, name, basename: name.replace(/\.md$/, ''), extension: 'md' };
    }

    function makeFolder(path: string): IFolder {
        return { path, name: path.split('/').pop() || '', children: [] };
    }

    function isDirectChild(path: string, folderPath: string): boolean {
        return path.startsWith(folderPath + '/')
            && path.split('/').length === folderPath.split('/').length + 1;
    }

    beforeEach(() => {
        files = new Map();
        folders = new Map();
        metadata = new Map();

        mockApp = {
            getSettings: jest.fn(() => ({
                phoneFormat: 'FR',
                dateFormat: 'DD/MM/YYYY',
                timeFormat: '24h',
                timezone: 'Europe/Paris',
                numberLocale: 'fr-FR',
                currencySymbol: '€'
            })),
            readFile: jest.fn(async () => ''),
            writeFile: jest.fn(async () => {}),
            createFile: jest.fn(async (path: string): Promise<IFile> => {
                const file = makeFile(path);
                files.set(path, file);
                return file;
            }),
            // Comme Obsidian : refuse de renommer vers un chemin existant
            move: jest.fn(async (item: IFile | IFolder, newPath: string): Promise<void> => {
                if (files.has(newPath) || folders.has(newPath)) {
                    throw new Error(`Path already exists: ${newPath}`);
                }
                const oldPath = item.path;
                if ('extension' in item) {
                    files.delete(oldPath);
                    item.path = newPath;
                    item.name = newPath.split('/').pop() || '';
                    item.basename = item.name.replace(/\.md$/, '');
                    files.set(newPath, item);
                    const meta = metadata.get(oldPath);
                    if (meta) {
                        metadata.delete(oldPath);
                        metadata.set(newPath, meta);
                    }
                    return;
                }
                // Dossier : relocalise tous les descendants
                folders.delete(oldPath);
                for (const [path, file] of Array.from(files.entries())) {
                    if (path === oldPath || path.startsWith(oldPath + '/')) {
                        files.delete(path);
                        const newFilePath = newPath + path.substring(oldPath.length);
                        file.path = newFilePath;
                        file.name = newFilePath.split('/').pop() || '';
                        file.basename = file.name.replace(/\.md$/, '');
                        files.set(newFilePath, file);
                        const meta = metadata.get(path);
                        if (meta) {
                            metadata.delete(path);
                            metadata.set(newFilePath, meta);
                        }
                    }
                }
                for (const [path, folder] of Array.from(folders.entries())) {
                    if (path.startsWith(oldPath + '/')) {
                        folders.delete(path);
                        const newFolderPath = newPath + path.substring(oldPath.length);
                        folder.path = newFolderPath;
                        folder.name = newFolderPath.split('/').pop() || '';
                        folders.set(newFolderPath, folder);
                    }
                }
                folders.set(newPath, { ...item, path: newPath, name: newPath.split('/').pop() || '' });
            }),
            delete: jest.fn(async (item: IFile | IFolder): Promise<void> => {
                files.delete(item.path);
                folders.delete(item.path);
            }),
            createFolder: jest.fn(async (path: string): Promise<IFolder> => {
                const folder = makeFolder(path);
                folders.set(path, folder);
                return folder;
            }),
            listFiles: jest.fn(async (): Promise<IFile[]> => Array.from(files.values())),
            listFolders: jest.fn(async (): Promise<IFolder[]> => Array.from(folders.values())),
            getFile: jest.fn(async (path: string): Promise<IFile | IFolder | null> => {
                const file = files.get(path);
                if (file) {
                    return file;
                }
                if (folders.has(path)) {
                    // Enfants directs, calculés à la demande (comme TFolder)
                    const children: (IFile | IFolder)[] = [
                        ...Array.from(files.values()).filter(f => isDirectChild(f.path, path)),
                        ...Array.from(folders.values()).filter(f => isDirectChild(f.path, path))
                    ];
                    return { path, name: path.split('/').pop() || '', children };
                }
                return null;
            }),
            getAbsolutePath: jest.fn((relativePath: string) => `/vault/${relativePath}`),
            getName: jest.fn(() => 'Test Vault'),
            isFolder: jest.fn((file: IFile) => !('extension' in file)),
            isFile: jest.fn((file: IFile) => 'extension' in file),
            getUrl: jest.fn((path: string) => `file:///vault/${path}`),
            getMetadata: jest.fn(async (file: IFile): Promise<Record<string, any>> => {
                return { ...(metadata.get(file.path) || {}) };
            }),
            updateMetadata: jest.fn(async (file: IFile, meta: Record<string, any>) => {
                metadata.set(file.path, { ...meta });
            }),
            createButton: jest.fn(),
            createInput: jest.fn(),
            createDiv: jest.fn(() => document.createElement('div')),
            setIcon: jest.fn(),
            getTemplateContent: jest.fn(),
            getSetting: jest.fn(),
            setSetting: jest.fn(),
            getVaultPath: jest.fn(() => '/vault'),
            open: jest.fn(),
            waitForFileMetaDataUpdate: jest.fn(async (filePath: string, key: string, callback: () => Promise<void>) => {
                await callback();
            }),
            waitForMetaDataCacheUpdate: jest.fn(async (callback: () => Promise<void>) => {
                await callback();
            }),
            selectMedia: jest.fn(),
            selectMultipleFile: jest.fn(),
            selectFile: jest.fn(),
            selectClasse: jest.fn(),
            sendNotice: jest.fn()
        } as any;

        vault = new Vault(mockApp, {
            templateFolder: 'templates',
            personalName: 'Test User',
            configPath: 'config'
        });
    });

    /**
     * Scénario réel : institution "Acme" mal placée dans "Lieus/Acme/"
     * avec un enfant dans son dossier dédié, parent "42 - Loire" dans son
     * dossier, destination "France/AURA/42 - Loire/Instits/Acme" déjà
     * existante (destinationFiles permet de la remplir).
     */
    async function setupScenario(destinationFiles: string[] = []): Promise<Classe> {
        const parentFile = makeFile('France/AURA/42 - Loire/42 - Loire.md');
        files.set(parentFile.path, parentFile);
        folders.set('France/AURA/42 - Loire', makeFolder('France/AURA/42 - Loire'));
        metadata.set(parentFile.path, { Classe: 'Test' });

        const childFile = makeFile('Lieus/Acme/Acme.md');
        files.set(childFile.path, childFile);
        folders.set('Lieus/Acme', makeFolder('Lieus/Acme'));
        metadata.set(childFile.path, {
            parent: '[[France/AURA/42 - Loire/42 - Loire.md|42 - Loire]]',
            Classe: 'Test'
        });

        const grandchildFile = makeFile('Lieus/Acme/Pers/Bob.md');
        files.set(grandchildFile.path, grandchildFile);
        folders.set('Lieus/Acme/Pers', makeFolder('Lieus/Acme/Pers'));
        metadata.set(grandchildFile.path, { Classe: 'Test' });

        folders.set('France/AURA/42 - Loire/Instits', makeFolder('France/AURA/42 - Loire/Instits'));
        folders.set('France/AURA/42 - Loire/Instits/Acme', makeFolder('France/AURA/42 - Loire/Instits/Acme'));
        for (const destPath of destinationFiles) {
            const file = makeFile(destPath);
            files.set(file.path, file);
            metadata.set(file.path, { Classe: 'Test' });
        }

        const childClasse = new TestClasse(vault);
        const parentProp = new FileProperty('parent', vault, ['TestClasse'], {});
        childClasse.addProperty(parentProp);
        childClasse.setFile(new File(vault, childFile));
        jest.spyOn(parentProp, 'getParentFile').mockResolvedValue(new File(vault, parentFile));
        jest.spyOn(vault, 'createClasse').mockResolvedValue(childClasse);

        return childClasse;
    }

    test("le refresh range le dossier dédié quand la destination existe déjà (vide)", async () => {
        const childClasse = await setupScenario();

        // "Rafraichir l'objet" appelle classe.update()
        await childClasse.update();

        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Acme.md')).toBe(true);
        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Pers/Bob.md')).toBe(true);
        expect(files.has('Lieus/Acme/Acme.md')).toBe(false);
    });

    test("le refresh fusionne le contenu dans la destination si elle contient déjà des fichiers", async () => {
        const childClasse = await setupScenario([
            'France/AURA/42 - Loire/Instits/Acme/Existing.md'
        ]);

        await childClasse.update();

        // Le fichier déjà présent dans la destination est conservé
        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Existing.md')).toBe(true);
        // Le dossier dédié mal placé a bien été déplacé dedans
        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Acme.md')).toBe(true);
        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Pers/Bob.md')).toBe(true);
        expect(files.has('Lieus/Acme/Acme.md')).toBe(false);
    });

    /**
     * Variante "racine du vault" : le dossier dédié mal placé se trouve
     * directement à la racine (ex: "SIEL territoire energie Loire/"), pas
     * dans un sous-dossier. La destination existe déjà (vide).
     */
    async function setupRootScenario(): Promise<Classe> {
        const parentFile = makeFile('France/AURA/42 - Loire/42 - Loire.md');
        files.set(parentFile.path, parentFile);
        folders.set('France/AURA/42 - Loire', makeFolder('France/AURA/42 - Loire'));
        metadata.set(parentFile.path, { Classe: 'Test' });

        const childFile = makeFile('Acme/Acme.md');
        files.set(childFile.path, childFile);
        folders.set('Acme', makeFolder('Acme'));
        metadata.set(childFile.path, {
            parent: '[[France/AURA/42 - Loire/42 - Loire.md|42 - Loire]]',
            Classe: 'Test'
        });

        const grandchildFile = makeFile('Acme/Pers/Bob.md');
        files.set(grandchildFile.path, grandchildFile);
        folders.set('Acme/Pers', makeFolder('Acme/Pers'));
        metadata.set(grandchildFile.path, { Classe: 'Test' });

        // Destination déjà existante (reliquat vide)
        folders.set('France/AURA/42 - Loire/Instits', makeFolder('France/AURA/42 - Loire/Instits'));
        folders.set('France/AURA/42 - Loire/Instits/Acme', makeFolder('France/AURA/42 - Loire/Instits/Acme'));

        const childClasse = new TestClasse(vault);
        const parentProp = new FileProperty('parent', vault, ['TestClasse'], {});
        childClasse.addProperty(parentProp);
        childClasse.setFile(new File(vault, childFile));
        jest.spyOn(parentProp, 'getParentFile').mockResolvedValue(new File(vault, parentFile));
        jest.spyOn(vault, 'createClasse').mockResolvedValue(childClasse);

        return childClasse;
    }

    test("le refresh range un dossier dédié à la racine du vault quand la destination existe déjà (vide)", async () => {
        const childClasse = await setupRootScenario();

        await childClasse.update();

        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Acme.md')).toBe(true);
        expect(files.has('France/AURA/42 - Loire/Instits/Acme/Pers/Bob.md')).toBe(true);
        expect(files.has('Acme/Acme.md')).toBe(false);
    });

    /**
     * Cas Action : fichier à la racine SANS dossier dédié, le parent est
     * une ObjectProperty (clients) pointant vers le premier sous-champ
     * fichier (client). Le refresh doit déplacer le fichier dans le
     * sous-dossier configuré du parent.
     */
    test("le refresh range un fichier à la racine via un parent ObjectProperty (cas Action/clients)", async () => {
        // Client (institution GEG) dans son dossier dédié (nom du dossier = nom du fichier)
        const clientFile = makeFile('France/Instits/GEG/GEG.md');
        files.set(clientFile.path, clientFile);
        folders.set('France/Instits/GEG', makeFolder('France/Instits/GEG'));
        metadata.set(clientFile.path, { Classe: 'Test' });

        // Action à la racine, clients = [{ client: "[[...]]" }]
        const actionFile = makeFile('Action GEG 74 été 2026.md');
        files.set(actionFile.path, actionFile);
        metadata.set(actionFile.path, {
            Classe: 'Test',
            clients: [{ client: '[[France/Instits/GEG/GEG.md|GEG]]', contacts: [] }]
        });

        class TestAction extends Classe {
            static override parentPropertyName = 'clients';
            static override parentFolderName = 'Actions';
            static override create(vault: Vault): TestAction { return new TestAction(vault); }
        }

        const actionClasse = new TestAction(vault);
        const clientProp = new FileProperty('client', vault, ['TestClasse'], {});
        const clientsProp = new ObjectProperty('clients', vault, { client: clientProp }, {});
        actionClasse.addProperty(clientsProp);
        actionClasse.setFile(new File(vault, actionFile));
        // Le client (GEG) est résolu via getFromLink → createClasse : il faut
        // renvoyer une instance dont getFile() pointe vers GEG, pas l'action
        const clientClasse = new TestClasse(vault);
        clientClasse.setFile(new File(vault, clientFile));
        jest.spyOn(vault, 'createClasse').mockImplementation(async (fileArg: any) => {
            return fileArg.path === actionFile.path ? actionClasse : clientClasse;
        });

        await actionClasse.update();

        expect(files.has('France/Instits/GEG/Actions/Action GEG 74 été 2026.md')).toBe(true);
        expect(files.has('Action GEG 74 été 2026.md')).toBe(false);
    });

    /**
     * Cas Action GEG 74 réel : le fichier n'a PAS de clients → aucun parent
     * résolu → le refresh ne peut pas le ranger (il reste à la racine) et
     * hasUnresolvedParent() doit le signaler (notice honnête du plugin).
     */
    test("un fichier sans parent résolu n'est pas rangé et signale hasUnresolvedParent", async () => {
        const actionFile = makeFile('Action GEG 74 été 2026.md');
        files.set(actionFile.path, actionFile);
        metadata.set(actionFile.path, { Classe: 'Test' }); // pas de clients

        class TestAction extends Classe {
            static override parentPropertyName = 'clients';
            static override parentFolderName = 'Actions';
            static override create(vault: Vault): TestAction { return new TestAction(vault); }
        }

        const actionClasse = new TestAction(vault);
        const clientProp = new FileProperty('client', vault, ['TestClasse'], {});
        const clientsProp = new ObjectProperty('clients', vault, { client: clientProp }, {});
        actionClasse.addProperty(clientsProp);
        actionClasse.setFile(new File(vault, actionFile));
        jest.spyOn(vault, 'createClasse').mockResolvedValue(actionClasse);

        await actionClasse.update();

        // Pas de parent : le fichier ne bouge pas
        expect(files.has('Action GEG 74 été 2026.md')).toBe(true);

        // ... et la classe expose l'impossibilité de le ranger
        expect(await (actionClasse as any).hasUnresolvedParent()).toBe(true);

        // Une classe sans parent configuré ne signale rien
        const orphansClasse = new TestClasse(vault);
        orphansClasse.setFile(new File(vault, actionFile));
        expect(await (orphansClasse as any).hasUnresolvedParent()).toBe(false);
    });
});
