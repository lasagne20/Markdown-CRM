import { Vault } from '../../src/vault/Vault';
import { File } from '../../src/vault/File';
import { DynamicClassFactory } from '../../src/Config/DynamicClassFactory';
import { IApp, IFile, IFolder, ISettings } from '../../src/interfaces/IApp';

/**
 * Reproduction intégrale du cas réel "SIEL territoire energie Loire" :
 * institution dans son dossier dédié à la RACINE du vault (avec un Pers/),
 * lieu "[[42 - Loire]]" résolu, destination dédiée
 * "France/AURA/42 - Loire/Instits/SIEL territoire energie Loire" déjà
 * existante (reliquat vide d'un ancien rangement). Le "Rafraichir l'objet"
 * (classe.update()) doit déplacer le dossier dédié complet.
 *
 * Contrairement aux tests unitaires existants : aucun mock de
 * getParentFile/findChildren — la vraie résolution de lien
 * (getFromLink), la vraie usine de classes dynamiques (config YAML
 * Institution fidèle) et le vrai findChildren sont exercés.
 */

const INSTITUTION_YAML = `
className: "Institution"
classIcon: "landmark"

parent:
  property: "lieu"
  folder: "Instits"

properties:
  name:
    type: "NameProperty"

  type:
    type: "SelectProperty"
    tooltip: "Type institution"
    aliases: ["Type institution", "Type"]
    icon: "building"
    options:
      - name: "Entreprise"
        color: "red"
      - name: "Association"
        color: "blue"
      - name: "Collectivité"
        color: "green"

  groupe:
    type: "FileProperty"
    tooltip: "Groupe"
    aliases: ["Groupe"]
    classes: ["Institution"]
    icon: "building-2"

  site:
    type: "LinkProperty"
    tooltip: "Site web"
    aliases: ["Site web", "Site"]
    icon: "globe"

  email:
    type: "EmailProperty"
    tooltip: "Email"
    aliases: ["Email"]
    icon: "mail"

  telephone:
    type: "PhoneProperty"
    tooltip: "Telephone"
    aliases: ["Telephone", "Téléphone"]

  relation:
    type: "MultiSelectProperty"
    tooltip: "Type de relation"
    aliases: ["Type de relation", "Relation"]
    options:
      - name: "financeurs"
        color: ""
      - name: "vecteur"
        color: ""
      - name: "clients"
        color: ""
      - name: "support"
        color: ""

  lieu:
    type: "FileProperty"
    tooltip: "Lieu"
    aliases: ["Lieu"]
    classes: ["Lieu"]
    icon: "map-pin"

  domaine:
    type: "MultiSelectProperty"
    tooltip: "Domaine"
    aliases: ["Domaine"]
    options:
      - name: "santé"
        color: ""
      - name: "éducation"
        color: ""

  adresse:
    type: "AdressProperty"
    tooltip: "Adresse"
    aliases: ["Adresse"]
    icon: "map-pin"

  priority:
    type: "RatingProperty"
    tooltip: "Priorité"
    aliases: ["Priorité", "Priority"]
    icon: "star"

  etat:
    type: "SelectProperty"
    tooltip: "Etat"
    aliases: ["Etat"]
    options:
      - name: "Pas encore contacté"
        color: "gray"
      - name: "Prise de contact en cours"
        color: "blue"

  interlocuteur:
    type: "FileProperty"
    tooltip: "Interlocuteur principal"
    classes: ["Commercial"]
    icon: "circle-user"

  tache:
    type: "SelectProperty"
    tooltip: "Prochaine tache"
    aliases: ["Prochaine tache", "Tache"]
    options:
      - name: "Prise de contact"
        color: "blue"
      - name: "Relance 1"
        color: "green"

  prochaineRelance:
    type: "DateProperty"
    aliases: ["ProchaineRelance", "Prochain contact"]
    title: "Prochaine relance"
    tooltip: "Date de la prochaine relance prévue"
    icon: "calendar-plus"

  dernierContact:
    type: "FormulaProperty"
    aliases: ["DernierContact", "Dernier contact"]
    title: "Dernier contact"
    tooltip: "Date du dernier contact avec cette institution"
    icon: "calendar-check"
    formula: >
      if (suivie && suivie.length > 0) {
        let dates = suivie.map(entry => new Date(entry.date));
        let latestDate = new Date(Math.max.apply(null, dates));
        return latestDate.toISOString().split('T')[0];
      } else {
        return null;
      }

  suivie:
    type: "ObjectProperty"
    aliases: ["Suivie"]
    title: "Suivie"
    tooltip: "Suivi des contacts"
    appendFirst: true
    properties:
      date:
        type: "DateProperty"
        title: "Date"
        aliases: ["Date"]
        icon: "calendar"

      interlocuteur:
        type: "FileProperty"
        aliases: ["Interlocuteur"]
        classes: ["Commercial"]
        icon: "circle-user-round"
        title: "Interlocuteur"

      type:
        type: "SelectProperty"
        aliases: ["Type"]
        icon: "send-horizontal"
        title: "Type de contact"
        options:
          - name: "Appel"
            color: "yellow"
          - name: "Email"
            color: "green"
          - name: "Rencontre"
            color: "blue"

      description:
        type: "TextProperty"
        aliases: ["Description"]
        icon: "note-text"
`;

const LIEU_YAML = `
className: "Lieu"
classIcon: "map-pin"

parent:
  property: "parent"

properties:
  type:
    type: "SelectProperty"
    tooltip: "Type"
    aliases: ["Type"]
    options:
      - name: "Commune"
        color: "blue"
      - name: "Departement"
        color: "green"

  parent:
    type: "FileProperty"
    tooltip: "Parent"
    classes: ["Lieu"]
    aliases: ["Parent"]
    icon: "map-pin"
`;

const PERSONNE_YAML = `
className: "Personne"
classIcon: "circle-user-round"

parent:
  property: "institutions"
  folder: "Pers"

properties:
  institutions:
    type: "MultiFileProperty"
    tooltip: "Institutions"
    aliases: ["Institutions", "Institution"]
    classes: ["Institution"]
    icon: "landmark"
`;

describe('Classe - reproduction réelle : SIEL territoire energie Loire ne bouge pas au refresh', () => {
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
            ['Config/Institution.yaml', INSTITUTION_YAML],
            ['Config/Lieu.yaml', LIEU_YAML],
            ['Config/Personne.yaml', PERSONNE_YAML]
        ]);

        const settings: ISettings = {
            classePropertyName: 'Classe',
            classePropertyAliases: ['classe', 'Type'],
            phoneFormat: 'FR',
            dateFormat: 'DD/MM/YYYY',
            timeFormat: '24h',
            timezone: 'Europe/Paris',
            numberLocale: 'fr-FR',
            currencySymbol: '€'
        };

        mockApp = {
            getSettings: jest.fn(() => settings),
            readFile: jest.fn(async (file: IFile) => configContents.get(file.path) ?? '---\n---\n'),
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
                if (configContents.has(path)) {
                    return { path, name: path.split('/').pop() || '', basename: path, extension: 'yaml' } as IFile;
                }
                if (folders.has(path)) {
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

        // ---- Arborescence réelle du vault (sous-ensemble pertinent) ----
        // Parent : 42 - Loire.md dans son dossier dédié "France/AURA/42 - Loire"
        folders.set('France', makeFolder('France'));
        folders.set('France/AURA', makeFolder('France/AURA'));
        folders.set('France/AURA/42 - Loire', makeFolder('France/AURA/42 - Loire'));
        const loireFile = makeFile('France/AURA/42 - Loire/42 - Loire.md');
        files.set(loireFile.path, loireFile);
        metadata.set(loireFile.path, { classe: 'Lieu', type: 'Departement' });

        // SIEL : dossier dédié à la RACINE du vault, avec Pers/ (2 personnes)
        folders.set('SIEL territoire energie Loire', makeFolder('SIEL territoire energie Loire'));
        folders.set('SIEL territoire energie Loire/Pers', makeFolder('SIEL territoire energie Loire/Pers'));
        const sielFile = makeFile('SIEL territoire energie Loire/SIEL territoire energie Loire.md');
        files.set(sielFile.path, sielFile);
        // Frontmatter réel du fichier
        metadata.set(sielFile.path, {
            classe: 'Institution',
            lieu: '[[42 - Loire]]',
            type: 'Entreprise',
            etat: 'Pas encore contacté',
            tache: 'Prise de contact',
            groupe: '',
            site: '',
            email: '',
            telephone: '',
            interlocuteur: ''
        });
        const pers1 = makeFile('SIEL territoire energie Loire/Pers/Franck Ruard.md');
        files.set(pers1.path, pers1);
        metadata.set(pers1.path, { classe: 'Personne', Institutions: ['[[SIEL territoire energie Loire]]'] });
        const pers2 = makeFile('SIEL territoire energie Loire/Pers/Patrick Mounier.md');
        files.set(pers2.path, pers2);
        metadata.set(pers2.path, { classe: 'Personne', Institutions: ['[[SIEL territoire energie Loire]]'] });

        // Destination déjà existante (reliquat vide) — cas réel observé dans le vault
        folders.set('France/AURA/42 - Loire/Instits', makeFolder('France/AURA/42 - Loire/Instits'));
        folders.set('France/AURA/42 - Loire/Instits/SIEL territoire energie Loire',
            makeFolder('France/AURA/42 - Loire/Instits/SIEL territoire energie Loire'));
    });

    afterEach(() => {
        (Vault as any).dynamicClassFactory = null;
        (Vault as any).processManager = null;
    });

    it('le refresh range le dossier dédié SIEL dans France/AURA/42 - Loire/Instits', async () => {
        const sielFile = files.get('SIEL territoire energie Loire/SIEL territoire energie Loire.md')!;
        const classe = await vault.getFromFile(new File(vault, sielFile));

        expect(classe).toBeDefined();
        expect(classe!.getName()).toBe('SIEL territoire energie Loire');

        // "Rafraichir l'objet" appelle classe.update()
        await classe!.update();

        expect(files.has('France/AURA/42 - Loire/Instits/SIEL territoire energie Loire/SIEL territoire energie Loire.md')).toBe(true);
        expect(files.has('France/AURA/42 - Loire/Instits/SIEL territoire energie Loire/Pers/Franck Ruard.md')).toBe(true);
        expect(files.has('SIEL territoire energie Loire/SIEL territoire energie Loire.md')).toBe(false);
    });
});
