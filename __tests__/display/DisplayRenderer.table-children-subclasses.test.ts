/**
 * Table smartFilter children — filtre de classe tolérant aux
 * sous-classes : une fiche Ecole (extend: Institution) créée dans la
 * commune doit apparaître dans la table « Institutions dans la
 * commune » (source class Institution, smartFilter children). Avant
 * le fix : comparaison exacte du nom de classe -> l'école (et les
 * centres de loisirs) étaient exclus de la table.
 */
import { Vault } from '../../src/vault/Vault';
import { File } from '../../src/vault/File';
import { DisplayRenderer } from '../../src/display/DisplayRenderer';
import path from 'path';
import fs from 'fs';

describe('DisplayRenderer - table children + sous-classes', () => {
    let vault: Vault;
    let mockApp: any;
    let metadataStore: Map<string, any>;

    beforeAll(async () => {
        const testConfigPath = path.join(__dirname, 'test-configs-datatable');
        metadataStore = new Map();

        mockApp = {
            getFile: jest.fn(),
            readFile: jest.fn(),
            vault: { getFiles: jest.fn(() => []) },
            getSettings: jest.fn(() => ({ classePropertyName: 'classe' })),
            listFiles: jest.fn().mockResolvedValue([]),
            isFolder: jest.fn(() => false),
            setIcon: jest.fn(),
            createDiv: jest.fn(() => document.createElement('div')),
            getMetadata: jest.fn((file: any) => Promise.resolve(metadataStore.get(file.path) || {})),
            updateMetadata: jest.fn()
        };

        (mockApp.getFile as jest.Mock).mockImplementation(async (filePath: string) => {
            const basename = path.basename(filePath);
            const fullPath = path.join(testConfigPath, basename);
            if (fs.existsSync(fullPath)) {
                return { path: filePath, extension: path.extname(filePath).substring(1) };
            }
            return null;
        });

        (mockApp.readFile as jest.Mock).mockImplementation(async (file: any) => {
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

    async function getFilesForTable(source: any, childrenStubs: any[]): Promise<any[]> {
        const filePath = 'Communes/38260 - Mottier.md';
        metadataStore.set(filePath, { classe: 'Commune', nom: '38260 - Mottier' });
        const factory = vault.getDynamicClassFactory()!;
        const CommuneClass = await factory.getClass('Commune');
        const fileInstance = new File(vault, {
            path: filePath,
            name: '38260 - Mottier.md',
            basename: '38260 - Mottier',
            extension: 'md'
        } as any);
        const commune = new CommuneClass(vault, fileInstance);
        (commune as any).findChildren = jest.fn(async () => childrenStubs);

        const renderer = new DisplayRenderer(vault, (CommuneClass as any).Properties || {}, commune);
        return await (renderer as any).getFilesForTable(source, commune);
    }

    test("une fiche Ecole (extend Institution) apparaît dans la table class Institution", async () => {
        const stubs = [
            { name: 'Institution', nom: 'EDF Hydro' },
            { name: 'Ecole', nom: 'Groupe scolaire de Bocsozel' },
            { name: 'Personne', nom: 'Jean Martin' }
        ];

        const files = await getFilesForTable({ class: 'Institution', smartFilter: 'children' }, stubs);

        const names = files.map((f: any) => f.name);
        expect(names).toContain('Institution');
        expect(names).toContain('Ecole');
        expect(names).not.toContain('Personne');
    });

    test('le filtrage exact reste correct : un enfant Personne est exclu', async () => {
        const stubs = [
            { name: 'Personne', nom: 'Jean Martin' }
        ];
        const files = await getFilesForTable({ class: 'Institution', smartFilter: 'children' }, stubs);
        expect(files).toHaveLength(0);
    });

    test("class explicite Ecole ne remonte pas l'institution générique", async () => {
        const stubs = [
            { name: 'Institution', nom: 'EDF Hydro' },
            { name: 'Ecole', nom: 'Groupe scolaire de Bocsozel' }
        ];
        const files = await getFilesForTable({ class: 'Ecole', smartFilter: 'children' }, stubs);
        const names = files.map((f: any) => f.name);
        expect(names).toEqual(['Ecole']);
    });
});
