import { Vault } from '../../src/vault/Vault';
import { File } from '../../src/vault/File';
import { DynamicClassFactory } from '../../src/Config/DynamicClassFactory';
import { IApp, IFile, IFolder } from '../../src/interfaces/IApp';

/**
 * Latence d'affichage : une page Lieu/Institution contient ~10 items
 * `smartFilter: children` qui rappellent findChildren() à chaque rendu.
 * Chaque appel re-scanne tout le vault et instancie une classe PAR
 * FICHIER pour sonder les liens parent. Deux optimisations :
 * 1. findChildren mémoïsé pour la durée d'un rendu (read scope) ;
 * 2. la sonde n'instancie plus qu'UNE classe par nom de classe (les noms
 *    des propriétés-fichiers sont une donnée par classe, mémoïsés).
 */

const INSTITUTION_YAML = `
className: "Institution"
parent:
  property: "lieu"
  folder: "Instits"
properties:
  lieu:
    type: "FileProperty"
    aliases: ["Lieu"]
    classes: ["Institution"]
    icon: "map-pin"
`;

describe('findChildren - mémo par rendu et sonde sans instanciation', () => {
    let mockApp: IApp;
    let vault: Vault;
    let files: Map<string, IFile>;
    let folders: Map<string, IFolder>;
    let metadata: Map<string, Record<string, any>>;
    let configContents: Map<string, string>;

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
        configContents = new Map([
            ['Config/Institution.yaml', INSTITUTION_YAML]
        ]);

        mockApp = {
            getSettings: jest.fn(() => ({
                classePropertyName: 'Classe',
                classePropertyAliases: ['classe', 'Type']
            })),
            readFile: jest.fn(async (file: IFile) => configContents.get(file.path) ?? '---\n---\n'),
            writeFile: jest.fn(async () => {}),
            createFile: jest.fn(async (path: string) => { const f = makeFile(path); files.set(path, f); return f; }),
            move: jest.fn(async () => {}),
            delete: jest.fn(async () => {}),
            createFolder: jest.fn(async (path: string) => { const f = makeFolder(path); folders.set(path, f); return f; }),
            listFiles: jest.fn(async () => Array.from(files.values())),
            listFolders: jest.fn(async () => Array.from(folders.values())),
            getFile: jest.fn(async (path: string) => {
                const file = files.get(path);
                if (file) return file;
                if (configContents.has(path)) {
                    return { path, name: path.split('/').pop() || '', basename: path, extension: 'yaml' } as IFile;
                }
                if (folders.has(path)) {
                    const children = [
                        ...Array.from(files.values()).filter(f => isDirectChild(f.path, path)),
                        ...Array.from(folders.values()).filter(f => isDirectChild(f.path, path))
                    ];
                    return { path, name: path.split('/').pop() || '', children };
                }
                return null;
            }),
            getAbsolutePath: jest.fn((p: string) => `/vault/${p}`),
            getName: jest.fn(() => 'Test Vault'),
            isFolder: jest.fn((f: IFile) => !('extension' in f)),
            isFile: jest.fn((f: IFile) => 'extension' in f),
            getUrl: jest.fn((p: string) => `file:///vault/${p}`),
            getMetadata: jest.fn(async (file: IFile) => ({ ...(metadata.get(file.path) || {}) })),
            updateMetadata: jest.fn(async (file: IFile, meta: Record<string, any>) => {
                metadata.set(file.path, { ...(metadata.get(file.path) || {}), ...meta });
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
            waitForFileMetaDataUpdate: jest.fn(async (_p: string, _k: string, cb: () => Promise<void>) => { await cb(); }),
            waitForMetaDataCacheUpdate: jest.fn(async (cb: () => Promise<void>) => { await cb(); }),
            selectMedia: jest.fn(),
            selectMultipleFile: jest.fn(),
            selectFile: jest.fn(),
            selectClasse: jest.fn(),
            selectFromList: jest.fn(),
            sendNotice: jest.fn()
        } as any;

        vault = new Vault(mockApp, {
            templateFolder: 'templates',
            personalName: 'Test',
            configPath: 'Config'
        });
        (Vault as any).dynamicClassFactory = new DynamicClassFactory('Config', vault);
        (Vault as any).processManager = null;
    });

    afterEach(() => {
        (Vault as any).dynamicClassFactory = null;
        (Vault as any).processManager = null;
    });

    async function setupVault(nbChildren: number): Promise<any> {
        // Le parent : "Parent.md" avec son dossier dédié contenant nbChildren enfants
        folders.set('Parent', makeFolder('Parent'));
        const parentFile = makeFile('Parent/Parent.md');
        files.set(parentFile.path, parentFile);
        metadata.set(parentFile.path, { classe: 'Institution', lieu: '' });

        for (let i = 0; i < nbChildren; i++) {
            const child = makeFile(`Parent/Enfant ${i}.md`);
            files.set(child.path, child);
            metadata.set(child.path, { classe: 'Institution', lieu: '[[Parent]]' });
        }
        // Des fichiers hors dossier dédié qui pointent aussi vers Parent
        for (let i = 0; i < 5; i++) {
            const far = makeFile(`Ailleurs/Fichier ${i}.md`);
            files.set(far.path, far);
            metadata.set(far.path, { classe: 'Institution', lieu: '[[Parent]]' });
        }
        // Des fichiers sans lien
        for (let i = 0; i < 10; i++) {
            const other = makeFile(`Autre/Note ${i}.md`);
            files.set(other.path, other);
            metadata.set(other.path, { classe: 'Institution', lieu: '[[Personne Inconnue]]' });
        }

        return await vault.getFromFile(new File(vault, parentFile));
    }

    it('mémoïse findChildren pour la durée du rendu (read scope)', async () => {
        const parent = await setupVault(3);

        vault.beginReadScope();
        try {
            const first = await (parent as any).findChildren();
            const metadataCallsAfterFirst = (mockApp.getMetadata as jest.Mock).mock.calls.length;

            const second = await (parent as any).findChildren();

            // Le second appel est servi par le cache : aucune nouvelle lecture metadata
            expect((mockApp.getMetadata as jest.Mock).mock.calls.length).toBe(metadataCallsAfterFirst);
            expect(second.length).toBe(first.length);
            expect(second.length).toBe(3 + 5); // 3 dans le dossier dédié + 5 liés par lieu
        } finally {
            vault.endReadScope();
        }

        // Hors read scope : pas de cache, le scan repart pour de vrai
        await (parent as any).findChildren();
        expect((mockApp.getMetadata as jest.Mock).mock.calls.length).toBeGreaterThan(0);
    });

    it('le cache de findChildren est invalidé à la fermeture du read scope', async () => {
        const parent = await setupVault(2);

        vault.beginReadScope();
        await (parent as any).findChildren();
        vault.endReadScope();

        vault.beginReadScope();
        try {
            const metaCalls = (mockApp.getMetadata as jest.Mock).mock.calls.length;
            await (parent as any).findChildren();
            // Nouveau rendu = nouveau snapshot, le scan a bien repris
            expect((mockApp.getMetadata as jest.Mock).mock.calls.length).toBeGreaterThan(metaCalls);
        } finally {
            vault.endReadScope();
        }
    });

    it('la sonde n instancie pas une classe par fichier : createClasse appelée une fois par nom de classe', async () => {
        const parent = await setupVault(3); // 19 fichiers, tous de classe Institution

        const createClasseSpy = jest.spyOn(vault, 'createClasse');
        createClasseSpy.mockClear();

        vault.beginReadScope();
        try {
            const children = await (parent as any).findChildren();
            expect(children.length).toBe(8);

            // Après le fix : 1 sonde (cache par classe) + 8 chargements d'enfants
            // = ~9 instanciations. Avant le fix : une par fichier sondé (~15) +
            // 8 chargements = ~23.
            expect(createClasseSpy.mock.calls.length).toBeLessThanOrEqual(10);
        } finally {
            vault.endReadScope();
        }
    });
});
