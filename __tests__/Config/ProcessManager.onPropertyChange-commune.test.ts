/**
 * Repro du bug utilisateur : creation d'un Lieu, puis choix du type
 * "Commune" via la pastille (updatePropertyValue) — le process
 * ClassChangeProcessCommune (triggers onCreate + onPropertyChange,
 * condition type equals Commune, action UpdateClassAction) doit
 * commuter la classe vers Commune et enchaîner la fusion des données
 * (te38-mini.json) dans les propriétés vides.
 *
 * Ce test suit le chemin REEL : instance dynamique construite par la
 * factory, vraie Classe.updatePropertyValue, vrai File, settings
 * classePropertyName: 'classe' (minuscule, comme le plugin).
 */

import { Vault } from '../../src/vault/Vault';
import { File } from '../../src/vault/File';
import { IApp, IFile } from '../../src/interfaces/IApp';
import path from 'path';
import fs from 'fs';

describe('ProcessManager - onPropertyChange vers Commune (repro utilisateur)', () => {
    let vault: Vault;
    let mockApp: any;
    let fileInstance: File;
    let testConfigPath: string;
    let metadataStore: Map<string, any>;

    const FILE_PATH = 'Lieux/38 - Isère/CC Entre Bièvre et Rhône/38150 - Vernioz.md';

    beforeAll(async () => {
        testConfigPath = path.join(__dirname, 'test-configs-commune');
        metadataStore = new Map();

        // Métadonnées initiales : exactement la fiche de l'utilisateur
        // avant le clic sur la pastille (pas de type)
        metadataStore.set(FILE_PATH, {
            classe: 'Lieu',
            nom: '38150 - Vernioz'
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
            getSettings: jest.fn(() => ({
                classePropertyName: 'classe'
            })),
            listFiles: jest.fn().mockResolvedValue([]),
            isFolder: jest.fn(() => false),
            needDisplayRefresh: jest.fn(),
            setIcon: jest.fn(),
            sendNotice: jest.fn(),
            getCurrentFile: jest.fn().mockReturnValue({ path: FILE_PATH }),
            createDiv: jest.fn((className?: string) => {
                const div = document.createElement('div');
                if (className) div.className = className;
                return div;
            }),
            getMetadata: jest.fn((file: IFile) => {
                return Promise.resolve(metadataStore.get(file.path) || {});
            }),
            updateMetadata: jest.fn((file: IFile, metadata: any) => {
                metadataStore.set(file.path, metadata);
                return Promise.resolve();
            })
        };

        // Les configs et le fichier de données sont lus depuis test-configs-commune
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

        fileInstance = new File(vault, {
            path: FILE_PATH,
            basename: '38150 - Vernioz',
            extension: 'md'
        } as any);
    });

    it('updatePropertyValue(type, Commune) commute la classe et fusionne les données', async () => {
        const factory = vault.getDynamicClassFactory()!;
        expect(factory).toBeTruthy();

        const LieuClass = await factory.getClass('Lieu');
        const instance = new LieuClass(vault, fileInstance);

        // Clic sur la pastille : écriture du type, comme dans Obsidian
        await instance.updatePropertyValue('type', 'Commune');

        const metadata = metadataStore.get(FILE_PATH);
        console.log('Metadata après updatePropertyValue:', JSON.stringify(metadata, null, 2));

        // Le type doit être écrit
        expect(metadata.type).toBe('Commune');

        // Le process doit avoir commuté la classe
        expect(metadata.classe).toBe('Commune');

        // La fusion des données te38 doit avoir rempli les propriétés vides
        expect(metadata.telephone).toBe('04 74 84 60 00');
        expect(metadata.email).toBe('mairie@vernioz.fr');
        expect(metadata.adresse).toContain('Vernioz');
    });

    it('création depuis une donnée (suggesteur) : onCreate commute la classe', async () => {
        // Le suggesteur crée la fiche depuis l'entrée de données de la
        // classe Lieu (ex. geo.json) : le fichier naît avec classe: Lieu
        // et type: Commune, SANS passer par Vault.createFile.
        // createInstanceFromData doit maintenant lancer onCreate.
        metadataStore.delete(FILE_PATH);

        const factory = vault.getDynamicClassFactory()!;
        const geoItem = {
            nom: '38150 - Vernioz',
            type: 'Commune',
            code_postal: '38150',
            population: 1503
        };

        const instance = await (factory as any).createInstanceFromDataObject(
            'Lieu',
            geoItem,
            vault,
            [geoItem]
        );
        expect(instance).toBeTruthy();

        const createdFile = instance.getFile();
        expect(createdFile).toBeTruthy();

        const metadata = metadataStore.get(createdFile!.getPath());
        console.log('Metadata après création depuis donnée:', JSON.stringify(metadata, null, 2));

        expect(metadata.type).toBe('Commune');
        // Le process onCreate doit avoir commuté la classe Lieu -> Commune
        expect(metadata.classe).toBe('Commune');
        // et enchaîné la fusion des données te38
        expect(metadata.telephone).toBe('04 74 84 60 00');
    });
});
