/**
 * Migration d'alias de l'ObjectProperty "suivie" (clé historique
 * "Suivi" du frontmatter, cf. fiches Institution/Personne du vault).
 *
 * La migration tourne UNIQUEMENT dans onCreate() : création réelle
 * (Vault.createFile) ou "Refresh vault" (refreshAll -> onCreate par
 * fichier). L'ouverture d'une fiche existante (getFromFile) ne
 * migre PAS — c'est le comportement documenté ici.
 */
import { Vault } from '../../src/vault/Vault';
import { IFile } from '../../src/interfaces/IApp';
import * as fs from 'fs';
import * as path from 'path';

const SUIVI_ENTRIES = [
    {
        Date: '2025-03-21',
        Interlocuteur: ['Léo', 'Sylvie'],
        Moyen: 'Présentiel',
        Description: 'Regarder les collègues TER.'
    },
    {
        Communication: 'Mail',
        Date: '2025-03-18',
        Interlocuteur: ['Léo'],
        Type: ''
    }
];

describe('Classe - migration d\'alias suivie (Suivi -> suivie)', () => {
    let vault: Vault;
    let metadataStore: Map<string, any>;
    let rendererApp: any;

    beforeAll(async () => {
        const testConfigPath = path.join(__dirname, 'test-configs-suivie');
        metadataStore = new Map();

        // Fiche existante avec la clé HISTORIQUE "Suivi:" (pas "suivie:")
        metadataStore.set('Pers/Léo Dupont.md', {
            classe: 'Personne',
            email: 'leo@test.fr',
            Suivi: SUIVI_ENTRIES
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
            // La migration écrit les métadonnées mises à jour :
            // on les persiste dans le store pour vérifier
            updateMetadata: jest.fn(async (file: IFile, metadata: Record<string, any>) => {
                metadataStore.set(file.path, metadata);
            }),
            writeFile: jest.fn(),
            createFile: jest.fn(),
            createFolder: jest.fn(),
            move: jest.fn(),
            delete: jest.fn(),
            open: jest.fn(),
            setIcon: jest.fn(),
            sendNotice: jest.fn(),
            getSettings: jest.fn(() => ({
                classePropertyName: 'classe',
                deleteAliasesAfterMigration: true
            })),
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
            waitForFileMetaDataUpdate: jest.fn(async (_p: string, _k: string, cb: () => Promise<void>) => cb())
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

    it('ouverture seule (getFromFile) : PAS de migration, la propriété reste vide', async () => {
        const file = (await rendererApp.listFiles())[0];
        const classe = await vault.getFromFile(file);
        expect(classe).toBeDefined();

        // La clé historique n'est pas reconnue à la lecture :
        // la table "Suivie des contacts" est vide
        const value = await classe!.getPropertyValue('suivie');
        expect(value ?? null).toBeNull();
        expect(rendererApp.updateMetadata).not.toHaveBeenCalled();
    });

    it('onCreate (refreshAll / création) : Suivi: migre vers suivie:, données lisibles', async () => {
        const file = (await rendererApp.listFiles())[0];
        const classe = await vault.getFromFile(file);
        expect(classe).toBeDefined();

        await classe!.onCreate();

        // Métadonnées migrées : suivie: rempli, Suivi: supprimé ;
        // les clés imbriquées (Date, Interlocuteur) migrées aussi
        const metadata = await rendererApp.getMetadata(file);
        expect(Array.isArray(metadata.suivie)).toBe(true);
        expect(metadata.suivie).toHaveLength(2);
        expect(metadata.suivie[0].date).toBe('2025-03-21');
        expect(metadata.suivie[0].interlocuteur).toEqual(['Léo', 'Sylvie']);
        expect(metadata.Suivi).toBeUndefined();

        // Les clés non définies (Moyen, Communication) sont conservées
        expect(metadata.suivie[0].Moyen).toBe('Présentiel');

        // La propriété est maintenant lisible par la fiche
        const value = await classe!.getPropertyValue('suivie');
        expect(Array.isArray(value)).toBe(true);
        expect(value).toHaveLength(2);
    });

    it('refreshAll (bouton "Refresh vault") migre toutes les fiches du vault', async () => {
        // Une deuxième fiche avec la clé historique
        metadataStore.set('Pers/Sylvie Martin.md', {
            classe: 'Personne',
            Suivi: [{ Date: '2025-04-02', Interlocuteur: ['Sylvie'] }]
        });

        await vault.refreshAll();

        // Toutes les fiches du store sont migrées (Léo l'était déjà :
        // la migration est idempotente, pas de nouvel appel pour lui)
        for (const [, metadata] of metadataStore.entries()) {
            expect(Array.isArray(metadata.suivie)).toBe(true);
            expect(metadata.Suivi).toBeUndefined();
        }
        // La nouvelle fiche a bien été migrée par refreshAll
        expect(rendererApp.updateMetadata).toHaveBeenCalledWith(
            expect.objectContaining({ path: 'Pers/Sylvie Martin.md' }),
            expect.objectContaining({ suivie: expect.any(Array) })
        );
    });
});
