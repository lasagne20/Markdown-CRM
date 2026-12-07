import { Vault } from '../../src/vault/Vault';
import { Classe } from '../../src/vault/Classe';
import { IApp, IFile, IFolder, ISettings } from '../../src/interfaces/IApp';

/**
 * Bug : une valeur de propriété contenant des retours chariot (\r) est
 * sérialisée échappée par js-yaml à la création (fichier valide), mais la
 * valeur STOCKÉE garde son \r. À la prochaine réécriture du frontmatter par
 * Obsidian (processFrontMatter), dont le sérialiseur n'échappe pas \r, la
 * quote est "coupée" sur deux lignes : YAML invalide, frontmatter illisible.
 * Vault.createFile doit donc normaliser les \r / \r\n en \n dès la création.
 */
describe('Vault.createFile - sanitisation des retours chariot', () => {
    let mockApp: MockApp;
    let vault: Vault;
    let createdContents: Map<string, string>;

    class MockApp implements IApp {
        private files: Map<string, IFile> = new Map();
        private metadata: Map<string, Record<string, any>> = new Map();

        private settings: ISettings = {
            classePropertyName: 'Classe'
        };

        getSettings(): ISettings {
            return this.settings;
        }

        setSettings(settings: Partial<ISettings>): void {
            this.settings = { ...this.settings, ...settings };
        }

        async readFile(file: IFile): Promise<string> {
            return '---\n---\n';
        }

        async writeFile(file: IFile, content: string): Promise<void> {}

        async createFile(path: string, content: string): Promise<IFile> {
            const file: IFile = {
                path,
                name: path.split('/').pop() || '',
                basename: path.split('/').pop()?.replace('.md', '') || '',
                extension: 'md',
                parent: undefined,
                children: []
            };
            this.files.set(path, file);
            createdContents.set(path, content);

            const yaml = require('js-yaml');
            const match = content.match(/^---\r?\n([\s\S]+?)\r?\n---/);
            if (match) {
                this.metadata.set(path, yaml.load(match[1]) || {});
            } else {
                this.metadata.set(path, {});
            }
            return { ...file };
        }

        async delete(file: IFile | IFolder): Promise<void> {}

        async move(fileOrFolder: IFile | IFolder, newPath: string): Promise<void> {}

        async createFolder(path: string): Promise<IFolder> {
            return { path, name: path.split('/').pop() || '', children: [] };
        }

        async listFiles(folder?: IFolder): Promise<IFile[]> {
            return Array.from(this.files.values());
        }

        async listFolders(folder?: IFolder): Promise<IFolder[]> {
            return [];
        }

        async getFile(path: string): Promise<IFile | IFolder | null> {
            return this.files.get(path) || null;
        }

        getAbsolutePath(relativePath: string): string {
            return relativePath;
        }

        getName(): string {
            return 'TestVault';
        }

        isFolder(file: IFile): boolean {
            return !('extension' in file);
        }

        isFile(file: IFile): boolean {
            return 'extension' in file;
        }

        getUrl(path: string): string {
            return `vault://test/${path}`;
        }

        async getMetadata(file: IFile): Promise<Record<string, any>> {
            return this.metadata.get(file.path) || {};
        }

        async updateMetadata(file: IFile, metadata: Record<string, any>): Promise<void> {
            this.metadata.set(file.path, { ...this.metadata.get(file.path), ...metadata });
        }

        createButton(text: string, onClick: () => void): HTMLButtonElement {
            const button = document.createElement('button');
            button.textContent = text;
            button.onclick = onClick;
            return button;
        }

        createInput(type: string, value?: string): HTMLInputElement {
            const input = document.createElement('input');
            input.type = type;
            if (value !== undefined) input.value = value;
            return input;
        }

        createDiv(className?: string): HTMLDivElement {
            const div = document.createElement('div');
            if (className) div.className = className;
            return div;
        }

        setIcon(element: HTMLElement, iconName: string): void {
            element.setAttribute('data-icon', iconName);
        }

        async getTemplateContent(templateName: string): Promise<string> {
            return '';
        }

        getSetting(key: string): any {
            return (this.settings as any)[key];
        }

        async setSetting(key: string, value: any): Promise<void> {
            (this.settings as any)[key] = value;
        }

        getVaultPath(): string {
            return '/test/vault';
        }

        open(absoluteMediaPath: string): void {}

        async waitForFileMetaDataUpdate(filePath: string, key: string, callback: () => Promise<void>): Promise<void> {
            await callback();
        }

        async waitForMetaDataCacheUpdate(callback: () => Promise<void>): Promise<void> {
            await callback();
        }

        async selectMedia(vault: any, message: string): Promise<any> {
            return null;
        }

        async selectMultipleFile(vault: any, classes: string[], options: any): Promise<any> {
            return [];
        }

        async selectFile(vault: any, classes: string[], options: any): Promise<any> {
            return null;
        }

        async selectClasse(vault: any, classes: string[], options: any): Promise<any> {
            return null;
        }

        async selectFromList<T>(items: T[], options: {multiple: boolean, title?: string}): Promise<T | T[] | null> {
            return null;
        }

        sendNotice(message: string, timeout?: number): void {}
    }

    class TestPersonne extends Classe {
        static create(vault: Vault): TestPersonne {
            return new TestPersonne(vault);
        }
    }

    beforeEach(() => {
        createdContents = new Map();
        mockApp = new MockApp();
        vault = new Vault(mockApp, {
            templateFolder: '/templates',
            personalName: 'Test',
            configPath: './config'
        });

        (Vault as any).dynamicClassFactory = {
            getClass: jest.fn().mockResolvedValue(TestPersonne),
            getClassConfig: jest.fn().mockResolvedValue({
                className: 'TestPersonne',
                classIcon: 'circle-user-round',
                properties: {},
                process: []
            }),
            getConfigManager: jest.fn().mockReturnValue({
                loadClassData: jest.fn().mockResolvedValue([])
            })
        };
        (Vault as any).processManager = null;
    });

    afterEach(() => {
        (Vault as any).dynamicClassFactory = null;
        (Vault as any).processManager = null;
    });

    it("normalise les CR de la valeur écrite (bug réel : Code postale)", async () => {
        await vault.createFile(TestPersonne, 'Chella Denizot', {
            properties: { 'Code postale': '38042\r\rGrenoble Cedex 09' }
        });

        const content = createdContents.get('Chella Denizot.md') || '';
        const yaml = require('js-yaml');
        const fm = yaml.load(content.match(/^---\r?\n([\s\S]+?)\r?\n---/)![1]);
        // La valeur stockée ne doit plus contenir de \r : la prochaine
        // réécriture par processFrontMatter (Obsidian) ne doit pas pouvoir
        // produire un YAML invalide.
        expect((fm as any)['Code postale']).toBe('38042\n\nGrenoble Cedex 09');
        expect((fm as any)['Code postale']).not.toContain('\r');
    });

    it('normalise les CRLF et retire les autres caractères de contrôle', async () => {
        await vault.createFile(TestPersonne, 'Test Personne', {
            properties: {
                Adresse: '49 Rue Félix Esclangon\r\nCS 20183',
                note: 'a\x00b\x0bc\x1fd'
            }
        });

        const yaml = require('js-yaml');
        const content = createdContents.get('Test Personne.md') || '';
        const fm = yaml.load(content.match(/^---\r?\n([\s\S]+?)\r?\n---/)![1]);
        expect((fm as any).Adresse).toBe('49 Rue Félix Esclangon\nCS 20183');
        expect((fm as any).note).toBe('abcd');
    });
});
