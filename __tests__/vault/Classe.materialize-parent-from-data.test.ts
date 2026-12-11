/**
 * @jest-environment jsdom
 *
 * Matérialisation du parent depuis les data au rangement :
 * une Personne dont postes[0].institution pointe une commune SANS
 * fiche (ex : "38140 - Rives", entrée de te38.json — cas des délégués
 * créés depuis l'onglet Délégués de TE 38). Le rangement doit :
 * 1. trouver l'entrée dans les data d'une classe autorisée par la
 *    propriété (classes ["Institution", "Lieu"] + sous-classes →
 *    Commune / te38.json),
 * 2. la matérialiser comme une création normale
 *    (createInstanceFromDataObject, parents gérés en récursif),
 * 3. re-résoudre le lien et ranger la personne dans Pers/ de la
 *    commune nouvellement créée.
 * Avant le fix : le lien ne résolvait rien, la fiche restait dans
 * Personnes/ avec un lien cassé.
 */

import { Vault } from '../../src/vault/Vault';
import { Classe } from '../../src/vault/Classe';
import { ObjectProperty } from '../../src/properties/ObjectProperty';
import { FileProperty } from '../../src/properties/FileProperty';
import { TextProperty } from '../../src/properties/TextProperty';
import { File } from '../../src/vault/File';

class Personne extends Classe {
    static override parentPropertyNames = ['postes'];
    static override parentFolderName = 'Pers';
}

function makeIFile(path: string) {
    const parts = path.split('/');
    const name = parts[parts.length - 1];
    const basename = name.replace(/\.md$/, '');
    return { path, name, basename, extension: 'md', parent: { path: parts.slice(0, -1).join('/') } };
}

describe('Classe - Matérialisation du parent depuis les data (délégué / commune)', () => {
    let vault: any;
    let mockApp: any;
    let metadataStore: Record<string, any>;
    let factory: any;
    let configManager: any;
    let rivesMaterialisee: boolean;

    const personPath = 'Personnes/Chantal Rey/Chantal Rey.md';
    const rivesPath = 'France/AURA/38 - Isère/38140 - Rives/38140 - Rives.md';

    let iPerson: ReturnType<typeof makeIFile>;
    let iRives: ReturnType<typeof makeIFile>;

    beforeEach(() => {
        jest.clearAllMocks();
        rivesMaterialisee = false;
        iPerson = makeIFile(personPath);
        iRives = makeIFile(rivesPath);

        metadataStore = {
            [personPath]: {
                classe: 'Personne',
                postes: [{ institution: '[[38140 - Rives]]', poste: 'Élu' }],
            },
        };

        mockApp = {
            getMetadata: jest.fn((ifile: any) =>
                Promise.resolve(metadataStore[ifile.path] ?? null)
            ),
            updateMetadata: jest.fn((ifile: any, data: any) => {
                metadataStore[ifile.path] = data;
                return Promise.resolve();
            }),
            getFile: jest.fn().mockResolvedValue(null),
            move: jest.fn((ifile: any, newPath: string) => {
                const oldPath = ifile.path;
                const fileName = oldPath.split('/').pop();
                const destPath = newPath.endsWith('.md') ? newPath : `${newPath}/${fileName}`;
                if (metadataStore[oldPath] !== undefined) {
                    metadataStore[destPath] = metadataStore[oldPath];
                    delete metadataStore[oldPath];
                }
                ifile.path = destPath;
                return Promise.resolve();
            }),
            createFolder: jest.fn().mockResolvedValue(undefined),
            listFiles: jest.fn().mockResolvedValue([]),
            isFolder: jest.fn().mockReturnValue(false),
            getSettings: jest.fn().mockReturnValue({ classePropertyName: 'classe' }),
            setIcon: jest.fn(),
            createDiv: jest.fn(() => document.createElement('div')),
        };

        configManager = {
            getAvailableClasses: jest.fn(async () => ['Institution', 'Lieu', 'Commune']),
            getExtendedClasses: jest.fn(async (baseClasses: string[]) => [...baseClasses, 'Commune']),
            loadClassData: jest.fn(async (className: string) =>
                className === 'Commune'
                    ? [{ nom: '38140 - Rives', type: 'Commune', parent: '38 - Isère' }]
                    : []
            ),
        };

        factory = {
            getConfigManager: jest.fn(() => configManager),
            // Simule la matérialisation : la commune existe désormais
            createInstanceFromDataObject: jest.fn(async () => {
                rivesMaterialisee = true;
                return {} as any;
            }),
        };

        vault = {
            app: mockApp,
            getFromLink: jest.fn().mockImplementation(async (link: string) => {
                if (typeof link === 'string' && link.includes('38140 - Rives') && rivesMaterialisee) {
                    return { getFile: () => new File(vault, iRives as any) };
                }
                return undefined;
            }),
            listFiles: jest.fn().mockResolvedValue([]),
            getProcessManager: jest.fn().mockReturnValue({ runProcesses: jest.fn() }),
            createClasse: jest.fn(),
            getDynamicClassFactory: jest.fn(() => factory),
        } as any;
    });

    const buildPersonne = () => {
        const person = new Personne(vault, iPerson as any);

        const institutionProp = new FileProperty('institution', vault, ['Institution', 'Lieu'], {});
        const posteProp = new TextProperty('poste', vault, {});
        const postesProp = new ObjectProperty('postes', vault, {
            institution: institutionProp,
            poste: posteProp,
        }, {});

        person.addProperty(postesProp);
        return person;
    };

    test('updateParentFolder matérialise la commune depuis les data puis range la personne', async () => {
        const person = buildPersonne();

        // Aucun parent résolvable avant : le lien ne pointe aucune fiche
        const parentFile = await (person as any).getParentFile();
        expect(parentFile).toBeUndefined();

        await (person as any).updateParentFolder();

        // La commune a été matérialisée depuis les data de Commune
        // (sous-classe de Lieu autorisée par postes.institution)
        expect(factory.createInstanceFromDataObject).toHaveBeenCalledWith(
            'Commune',
            expect.objectContaining({ nom: '38140 - Rives' }),
            vault
        );

        // La personne a été déplacée dans Pers/ de la commune
        expect(mockApp.move).toHaveBeenCalled();
        const targetPaths = (mockApp.move.mock.calls as any[]).map(c => c[1] as string);
        const goodMove = targetPaths.some(p =>
            p.includes('38140 - Rives') && p.includes('Pers')
        );
        expect(goodMove).toBe(true);
    });

    test('onCreate tente le rangement même si le parent ne résout aucune fiche', async () => {
        const person = buildPersonne();

        await person.onCreate();

        expect(factory.createInstanceFromDataObject).toHaveBeenCalled();
        const targetPaths = (mockApp.move.mock.calls as any[]).map(c => c[1] as string);
        const goodMove = targetPaths.some(p =>
            p.includes('38140 - Rives') && p.includes('Pers')
        );
        expect(goodMove).toBe(true);
    });

    test('aucune entrée dans les data : pas de matérialisation, pas de déplacement', async () => {
        const person = buildPersonne();
        metadataStore[personPath] = {
            classe: 'Personne',
            postes: [{ institution: '[[99999 - Introuvable]]', poste: 'Élu' }],
        };

        await (person as any).updateParentFolder();

        expect(factory.createInstanceFromDataObject).not.toHaveBeenCalled();
        expect(mockApp.move).not.toHaveBeenCalled();
    });
});
