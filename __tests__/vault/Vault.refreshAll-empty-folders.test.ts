import { Vault } from '../../src/vault/Vault';
import { IApp, IFile, IFolder } from '../../src/interfaces/IApp';

/**
 * refreshAll ("Vault refresh") : nettoyage des dossiers vides.
 * Deux défaillances historiques :
 * 1. Une seule passe sur le snapshot de listFolders (ordre parent-avant-
 *    enfant, comme getAllFolders d'Obsidian) : un dossier ne devient vide
 *    qu'APRÈS la suppression de ses sous-dossiers vides — les chaînes de
 *    dossiers vides survivent au refresh.
 * 2. Aucun try/catch par fichier dans la boucle de rafraîchissement : une
 *    erreur sur UN fichier (lien cassé, frontmatter corrompu...) avorte
 *    tout le refresh, le nettoyage des dossiers vides ne s'exécute jamais.
 */
describe('Vault.refreshAll - suppression des dossiers vides', () => {
    let mockApp: IApp;
    let vault: Vault;
    let files: Map<string, IFile>;
    let folders: Map<string, IFolder>;
    let deletedPaths: string[];

    function makeFile(path: string): IFile {
        const name = path.split('/').pop() || '';
        return { path, name, basename: name.replace(/\.md$/, ''), extension: name.split('.').pop() || 'md' };
    }

    function makeFolder(path: string): IFolder {
        return { path, name: path.split('/').pop() || '', children: [] };
    }

    function directChildren(path: string): (IFile | IFolder)[] {
        const isDirect = (p: string) =>
            p.startsWith(path === '' ? '' : path + '/')
            && p.split('/').length === (path === '' ? 0 : path.split('/').length) + 1;
        return [
            ...Array.from(files.values()).filter(f => isDirect(f.path)),
            ...Array.from(folders.keys()).filter(isDirect)
        ];
    }

    function listFoldersSnapshot(): IFolder[] {
        // Ordre parent-avant-enfant, comme getAllFolders() d'Obsidian
        const paths = Array.from(folders.keys()).sort((a, b) => a.localeCompare(b));
        const ordered: string[] = [];
        const byDepth = paths.sort((a, b) => a.split('/').length - b.split('/').length);
        // profondeur croissante = parents avant enfants
        for (const p of byDepth) {
            ordered.push(p);
        }
        return ordered.map(p => ({ path: p, name: p.split('/').pop() || '', children: directChildren(p) }));
    }

    beforeEach(() => {
        files = new Map();
        folders = new Map();
        deletedPaths = [];

        mockApp = {
            getSettings: jest.fn(() => ({ classePropertyName: 'Classe', configPath: 'config', templateFolder: 'templates' })),
            listFiles: jest.fn(async (): Promise<IFile[]> => Array.from(files.values())),
            listFolders: jest.fn(async (): Promise<IFolder[]> => listFoldersSnapshot()),
            getFile: jest.fn(async (path: string): Promise<IFile | IFolder | null> => {
                const file = files.get(path);
                if (file) return file;
                if (folders.has(path)) {
                    return { path, name: path.split('/').pop() || '', children: directChildren(path) };
                }
                return null;
            }),
            delete: jest.fn(async (item: IFile | IFolder): Promise<void> => {
                deletedPaths.push(item.path);
                folders.delete(item.path);
                files.delete(item.path);
            }),
            getMetadata: jest.fn(async () => ({})),
            updateMetadata: jest.fn(async () => {}),
            sendNotice: jest.fn(),
            isFolder: jest.fn((f: IFile) => !('extension' in f)),
            isFile: jest.fn((f: IFile) => 'extension' in f)
        } as any;

        vault = new Vault(mockApp, {
            templateFolder: 'templates',
            personalName: 'Test User',
            configPath: 'config'
        });
    });

    test("nettoie une chaîne complète de dossiers vides et conserve les dossiers habités", async () => {
        // Chaîne vide : France/Ain/Gex (tous vides, aucune note)
        folders.set('France', makeFolder('France'));
        folders.set('France/Ain', makeFolder('France/Ain'));
        folders.set('France/Ain/Gex', makeFolder('France/Ain/Gex'));
        // Dossier vide isolé
        folders.set('Empty', makeFolder('Empty'));
        // Dossier habité : ne doit PAS être supprimé
        folders.set('France/Isere', makeFolder('France/Isere'));
        const keptFile = makeFile('France/Isere/Grenoble.md');
        files.set(keptFile.path, keptFile);

        const classe = { onCreate: jest.fn(), onUpdate: jest.fn(), getFile: () => null };
        jest.spyOn(vault, 'getFromFile').mockResolvedValue(classe as any);

        await vault.refreshAll();

        // La chaîne entière est nettoyée, jusqu'au dernier dossier vide
        expect(deletedPaths).toContain('France/Ain/Gex');
        expect(deletedPaths).toContain('France/Ain');
        expect(deletedPaths).toContain('Empty');
        // Les dossiers habités survivent
        expect(folders.has('France/Isere')).toBe(true);
        expect(folders.has('France')).toBe(true);
    });

    test("une erreur sur un fichier n'empêche pas le refresh ni le nettoyage", async () => {
        folders.set('Empty', makeFolder('Empty'));
        const brokenFile = makeFile('broken.md');
        files.set(brokenFile.path, brokenFile);

        // Le premier fichier provoque une erreur (frontmatter corrompu...)
        jest.spyOn(vault, 'getFromFile')
            .mockImplementation(async (fileArg: IFile) => {
                if (fileArg.path === 'broken.md') {
                    throw new Error('frontmatter illisible');
                }
                return null;
            });

        await vault.refreshAll();

        // Le refresh ne meurt pas : le nettoyage a quand même eu lieu
        expect(deletedPaths).toContain('Empty');
        expect(mockApp.sendNotice).toHaveBeenCalledWith('Vault refresh');
    });
});
