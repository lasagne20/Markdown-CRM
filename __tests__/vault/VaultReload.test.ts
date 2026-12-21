import { Vault } from '../../src/vault/Vault';
import { IApp, IFile, IFolder, ISettings } from '../../src/interfaces/IApp';

/**
 * Reproduces the settings button "Recharger les classes":
 * the plugin calls `initializePlugin()` which does `new Vault(...)`,
 * awaits `vault.initialize()` (the dynamic class registry is
 * repopulated asynchronously), then re-renders every view.
 */
describe('Vault reload (settings "Recharger les classes" button)', () => {
    let app: MockConfigApp;
    const configFiles: Map<string, IFile> = new Map();
    const configContents: Map<string, string> = new Map();

    class MockConfigApp implements IApp {
        private metadata: Map<string, Record<string, any>> = new Map();
        private settings: ISettings = {
            classePropertyName: 'Classe',
            deleteAliasesAfterMigration: false
        };

        getSettings(): ISettings {
            return this.settings;
        }

        setSettings(settings: Partial<ISettings>): void {
            this.settings = { ...this.settings, ...settings };
        }

        async readFile(file: IFile): Promise<string> {
            return configContents.get(file.path) || '---\n---\n';
        }

        async writeFile(file: IFile, content: string): Promise<void> {}

        async createFile(path: string, content: string): Promise<IFile> {
            const file = this.makeFile(path);
            this.metadata.set(path, {});
            return file;
        }

        async delete(file: IFile | IFolder): Promise<void> {}

        async move(fileOrFolder: IFile | IFolder, newPath: string): Promise<void> {}

        async createFolder(path: string): Promise<IFolder> {
            return { path, name: path.split('/').pop() || '', children: [] };
        }

        async listFiles(folder?: IFolder): Promise<IFile[]> {
            return Array.from(configFiles.values());
        }

        async listFolders(folder?: IFolder): Promise<IFolder[]> {
            return [];
        }

        async getFile(path: string): Promise<IFile | IFolder | null> {
            return configFiles.get(path) || null;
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
            this.metadata.set(file.path, metadata);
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

        async selectFromList<T>(items: T[], options: { multiple: boolean, title?: string }): Promise<T | T[]> {
            return options.multiple ? [] : null;
        }

        sendNotice(message: string, timeout?: number): void {}

        private makeFile(path: string): IFile {
            return {
                path,
                name: path.split('/').pop() || '',
                basename: (path.split('/').pop() || '').replace('.yaml', ''),
                extension: 'yaml',
                parent: undefined,
                children: []
            };
        }
    }

    /** Create or replace a class YAML config served by the mock app */
    function setClassConfig(className: string, yaml: object): void {
        const lines = Object.entries(yaml).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
        const path = `config/${className}.yaml`;
        if (!configFiles.has(path)) {
            configFiles.set(path, (app as any).makeFile(path));
        }
        // Simple YAML emitter (2-level nesting) for the shapes used here:
        // className: Foo
        // properties:
        //   note:
        //     type: TextProperty
        //     title: OldTitle
        const content: string[] = [];
        const emit = (prefix: string, value: any) => {
            for (const [key, subValue] of Object.entries(value)) {
                if (subValue !== null && typeof subValue === 'object' && !Array.isArray(subValue)) {
                    content.push(`${prefix}${key}:`);
                    emit(`${prefix}  `, subValue);
                } else {
                    content.push(`${prefix}${key}: ${subValue}`);
                }
            }
        };
        emit('', yaml);
        configContents.set(path, content.join('\n'));
    }

    function removeClassConfig(className: string): void {
        const path = `config/${className}.yaml`;
        configFiles.delete(path);
        configContents.delete(path);
    }

    /** Fresh plugin start: reset the static class registry */
    beforeEach(() => {
        configFiles.clear();
        configContents.clear();
        app = new MockConfigApp();
        Vault.classes = {};
        (Vault as any).dynamicClassFactory = null;
        (Vault as any).processManager = null;
    });

    it('serves the updated class config once initialization is awaited', async () => {
        setClassConfig('Foo', {
            className: 'Foo',
            classIcon: 'a',
            properties: {
                note: { type: 'TextProperty', title: 'OldTitle' }
            }
        });

        const vault1 = new Vault(app, { configPath: 'config' } as any);
        await vault1.initialize();
        expect(Vault.classes['Foo']).toBeDefined();
        expect(Vault.classes['Foo'].Properties['note'].title).toBe('OldTitle');

        // User edits the YAML config (e.g. renames the property title)
        setClassConfig('Foo', {
            className: 'Foo',
            classIcon: 'a',
            properties: {
                note: { type: 'TextProperty', title: 'NewTitle' }
            }
        });

        // The reload button: initializePlugin() creates a new Vault and
        // must await its initialization before refreshing the views.
        const vault2 = new Vault(app, { configPath: 'config' } as any);
        await vault2.initialize();

        // What a view reads at render time:
        expect(Vault.classes['Foo'].Properties['note'].title).toBe('NewTitle');
    });

    it('removes deleted classes from the registry on reload', async () => {
        setClassConfig('Foo', {
            className: 'Foo',
            classIcon: 'a',
            properties: { note: { type: 'TextProperty', title: 'Title' } }
        });
        setClassConfig('Bar', {
            className: 'Bar',
            classIcon: 'b',
            properties: { note: { type: 'TextProperty', title: 'Title' } }
        });

        const vault1 = new Vault(app, { configPath: 'config' } as any);
        await vault1.initialize();
        expect(Object.keys(Vault.classes)).toEqual(expect.arrayContaining(['Foo', 'Bar']));

        // User deletes Bar.yaml from the config folder
        removeClassConfig('Bar');

        const vault2 = new Vault(app, { configPath: 'config' } as any);
        await vault2.initialize();

        expect(Object.keys(Vault.classes)).toEqual(expect.arrayContaining(['Foo']));
        expect(Object.keys(Vault.classes)).not.toContain('Bar');
    });

    it('recreates the process manager on reload (no frozen static singleton)', async () => {
        setClassConfig('Foo', {
            className: 'Foo',
            classIcon: 'a',
            properties: { note: { type: 'TextProperty', title: 'Title' } }
        });

        const vault1 = new Vault(app, { configPath: 'config' } as any);
        await vault1.initialize();
        const manager1 = vault1.getProcessManager();

        const vault2 = new Vault(app, { configPath: 'config' } as any);
        await vault2.initialize();
        const manager2 = vault2.getProcessManager();

        // The reload must not keep serving the pre-reload process manager
        expect(manager2).not.toBe(manager1);
    });
});
