/**
 * @jest-environment jsdom
 *
 * Liens cassés au renommage : Obsidian met à jour automatiquement les
 * wikilinks du corps des notes et des propriétés frontmatter SIMPLES
 * (chaîne ou liste de chaînes), mais PAS les liens imbriqués dans les
 * valeurs complexes YAML — les entrées d'ObjectProperty :
 *
 *     clients:
 *       - client: "[[Institutions/Vieille Ent.md|Vieille Ent]]"
 *
 * Quand "Vieille Ent.md" est renommée (explorateur, RenameFileAction,
 * process de génération de titre), ce lien continue de pointer vers
 * l'ancien chemin : la fiche Action affiche un lien mort et perd la
 * relation client.
 *
 * Comportement attendu (Vault.updateLinksOnRename, appelé par le plugin
 * sur l'évènement 'rename' d'Obsidian) :
 *   - liens "chemin complet" ([[path/ancien.md|alias]]) : le chemin est
 *     réécrit vers le nouveau, l'alias est préservé ;
 *   - liens "nom seul" ([[Ancien Nom]]) : le nom est remplacé par le
 *     nouveau nom de fichier ;
 *   - les valeurs sans rapport ne sont pas touchées ;
 *   - seuls les fichiers contenant l'ancien lien sont réécrits.
 */

import { Vault } from '../../src/vault/Vault';

// ---------------------------------------------------------------------------
// Mock app : magasin de métadonnées + disque simulé (pattern du test
// Classe.file-move-cache-desync)
// ---------------------------------------------------------------------------
function makeIFile(path: string) {
    const parts = path.split('/');
    const name = parts[parts.length - 1];
    const basename = name.replace(/\.md$/, '');
    const parent = { path: parts.slice(0, -1).join('/') };
    return { path, name, basename, extension: 'md', parent };
}

describe('Vault.updateLinksOnRename - liens des ObjectProperty au renommage', () => {
    let metadataStore: Record<string, any>;
    let filesOnDisk: Set<string>;
    let mockApp: any;
    let vault: Vault;

    const entOldPath = 'Institutions/Vieille Ent.md';
    const entNewPath = 'Institutions/Nouvelle Ent.md';
    const actionPath = 'Actions/2026 - Action marché.md';
    const otherActionPath = 'Actions/2026 - Autre action.md';
    const personnePath = 'Personnes/Léo Dupont.md';

    beforeEach(() => {
        metadataStore = {
            [entOldPath]: { classe: 'Institution', nom: 'Vieille Ent' },
            [personnePath]: { classe: 'Personne', nom: 'Léo Dupont' },
            [actionPath]: {
                classe: 'Action',
                // Lien chemin complet avec alias, imbriqué dans une
                // entrée ObjectProperty (clients) : le cas rapporté
                clients: [
                    {
                        client: `[[${entOldPath}|Vieille Ent]]`,
                        nombre: '12',
                    },
                ],
                financeurs: [
                    {
                        // Lien "nom seul", lui aussi imbriqué
                        financeur: '[[Vieille Ent]]',
                        montant: '520',
                    },
                ],
                // Propriété simple : Obsidian la met à jour lui-même,
                // elle ne doit PAS être cassée par notre réécriture
                commercial: `[[${personnePath}|Léo Dupont]]`,
            },
            [otherActionPath]: {
                classe: 'Action',
                // Aucun lien vers la fiche renommée : ne doit pas être
                // réécrit (updateMetadata pas appelé)
                commercial: `[[${personnePath}|Léo Dupont]]`,
            },
        };

        filesOnDisk = new Set([entOldPath, actionPath, otherActionPath, personnePath]);

        mockApp = {
            getMetadata: jest.fn((ifile: any) =>
                Promise.resolve(metadataStore[ifile.path] ?? null)),
            updateMetadata: jest.fn((ifile: any, data: any) => {
                if (!filesOnDisk.has(ifile.path)) {
                    throw new Error(`File not found: ${ifile.path}`);
                }
                // Fidèle au plugin (App.ts) : merge, pas remplacement
                metadataStore[ifile.path] = {
                    ...metadataStore[ifile.path],
                    ...data,
                };
                return Promise.resolve();
            }),
            listFiles: jest.fn(async () =>
                [...filesOnDisk].map(p => makeIFile(p))),
            getFile: jest.fn((path: string) =>
                filesOnDisk.has(path) ? makeIFile(path) : null),
            getSettings: jest.fn().mockReturnValue({ classePropertyName: 'classe' }),
            sendNotice: jest.fn(),
            readFile: jest.fn().mockResolvedValue(''),
        };

        vault = new Vault(mockApp, {
            templateFolder: '/templates',
            personalName: 'Test',
            configPath: './config',
        } as any);
    });

    it("PLANTE : lien chemin complet dans un ObjectProperty réécrit vers le nouveau chemin, alias préservé", async () => {
        // Renommage : la fiche existe désormais sous le nouveau chemin
        filesOnDisk.delete(entOldPath);
        filesOnDisk.add(entNewPath);
        const data = metadataStore[entOldPath];
        delete metadataStore[entOldPath];
        metadataStore[entNewPath] = data;

        await vault.updateLinksOnRename(entOldPath, entNewPath);

        const action = metadataStore[actionPath];
        expect(action.clients[0].client).toBe('[[Institutions/Nouvelle Ent.md|Vieille Ent]]');
        // Le reste de l'entrée est intact
        expect(action.clients[0].nombre).toBe('12');
    });

    it("PLANTE : lien nom seul dans un ObjectProperty remplacé par le nouveau nom", async () => {
        filesOnDisk.delete(entOldPath);
        filesOnDisk.add(entNewPath);
        const data = metadataStore[entOldPath];
        delete metadataStore[entOldPath];
        metadataStore[entNewPath] = data;

        await vault.updateLinksOnRename(entOldPath, entNewPath);

        const action = metadataStore[actionPath];
        expect(action.financeurs[0].financeur).toBe('[[Nouvelle Ent]]');
        expect(action.financeurs[0].montant).toBe('520');
    });

    it("PLANTE : les liens sans rapport ne sont pas modifiés", async () => {
        filesOnDisk.delete(entOldPath);
        filesOnDisk.add(entNewPath);
        const data = metadataStore[entOldPath];
        delete metadataStore[entOldPath];
        metadataStore[entNewPath] = data;

        await vault.updateLinksOnRename(entOldPath, entNewPath);

        const action = metadataStore[actionPath];
        expect(action.commercial).toBe(`[[${personnePath}|Léo Dupont]]`);
    });

    it("PLANTE : fichier sans lien vers la cible -> updateMetadata non appelé", async () => {
        filesOnDisk.delete(entOldPath);
        filesOnDisk.add(entNewPath);
        const data = metadataStore[entOldPath];
        delete metadataStore[entOldPath];
        metadataStore[entNewPath] = data;

        await vault.updateLinksOnRename(entOldPath, entNewPath);

        // L'autre action n'a aucun lien vers Vieille Ent : jamais réécrite
        expect(
            mockApp.updateMetadata.mock.calls.some(
                ([ifile]: any[]) => ifile.path === otherActionPath
            )
        ).toBe(false);
    });

    it("PLANTE : lien en chemin PARTIEL (suffixe de segments) réécrit vers le nouveau suffixe", async () => {
        // Lien [[38 - Isère/CC de l'Oisans]] : chemin partiel (suffixe du
        // chemin complet France/AURA/38 - Isère/CC de l'Oisans.md)
        const oldFull = "France/AURA/38 - Isère/CC de l'Oisans.md";
        const newFull = "France/AURA/38 - Isère/CC de l'Oisans 2.md";
        const actionPath2 = 'Actions/2027 - Action oisans.md';

        metadataStore = {
            [oldFull]: { classe: 'Lieu', type: 'EPCI' },
            [actionPath2]: {
                classe: 'Action',
                clients: [
                    // Chemin partiel SANS extension ni dossier racine
                    { client: "[[38 - Isère/CC de l'Oisans|Oisans]]" },
                    // Chemin partiel AVEC extension
                    { client: "[[38 - Isère/CC de l'Oisans.md|Oisans]]" },
                ],
            },
        };
        filesOnDisk = new Set([oldFull, actionPath2]);

        filesOnDisk.delete(oldFull);
        filesOnDisk.add(newFull);
        const data = metadataStore[oldFull];
        delete metadataStore[oldFull];
        metadataStore[newFull] = data;

        await vault.updateLinksOnRename(oldFull, newFull);

        const clients = metadataStore[actionPath2].clients;
        expect(clients[0].client).toBe("[[38 - Isère/CC de l'Oisans 2|Oisans]]");
        expect(clients[1].client).toBe("[[38 - Isère/CC de l'Oisans 2.md|Oisans]]");
    });

    it("PLANTE : renommage de dossier (préfixe de chemin), liens chemin complet réécrits", async () => {
        // Renommage du DOSSIER Institutions -> Organisations :
        // tous les liens [[Institutions/...]] doivent suivre
        const oldFolder = 'Institutions';
        const newFolder = 'Organisations';
        const oldPath = `${oldFolder}/Vieille Ent.md`;
        const newPath = `${newFolder}/Vieille Ent.md`;
        const actionPath2 = 'Actions/2027 - Action.md';

        metadataStore = {
            [oldPath]: { classe: 'Institution', nom: 'Vieille Ent' },
            [actionPath2]: {
                classe: 'Action',
                clients: [{ client: `[[${oldPath}|Vieille Ent]]` }],
            },
        };
        filesOnDisk = new Set([oldPath, actionPath2]);

        filesOnDisk.delete(oldPath);
        filesOnDisk.add(newPath);
        const data = metadataStore[oldPath];
        delete metadataStore[oldPath];
        metadataStore[newPath] = data;

        await vault.updateLinksOnRename(oldPath, newPath);

        expect(metadataStore[actionPath2].clients[0].client)
            .toBe(`[[${newPath}|Vieille Ent]]`);
    });
});
