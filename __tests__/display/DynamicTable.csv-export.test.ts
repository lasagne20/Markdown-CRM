import { DynamicTable } from '../../src/display/DynamicTable';
import { Vault } from '../../src/vault/Vault';

// Export CSV des DynamicTable : toutes les tables (fiches et blocs
// crm-display inline) passent par DynamicTable. L'export écrit un CSV
// dans Exports/ avec les données filtrées/triées affichées.
describe('DynamicTable - export CSV', () => {
    let mockVault: any;

    class TestFile {
        private data: any;
        private fileName: string;

        constructor(data: any, fileName: string) {
            this.data = data;
            this.fileName = fileName;
        }

        async getPropertyValue(propertyName: string): Promise<any> {
            return this.data[propertyName];
        }

        getProperty(_propertyName: string): any {
            return undefined;
        }

        getFile(): any {
            return {
                getName: (withExtension?: boolean) =>
                    withExtension ? `${this.fileName}.md` : this.fileName,
                name: `${this.fileName}.md`,
                basename: this.fileName
            };
        }

        getPath(): string {
            return `test/${this.fileName}.md`;
        }

        getName(): string {
            return this.fileName;
        }
    }

    const columns = [
        { name: 'Nom', propertyName: '_fileName' },
        { name: 'Ville', propertyName: 'ville' },
        { name: 'Notes', propertyName: 'notes' }
    ];

    const makeFiles = () => ([
        new TestFile({ ville: 'Grenoble', notes: 'Contact, vu sur place' }, 'Ecole A'),
        new TestFile({ ville: 'Chorges', notes: 'Dire "bonjour"' }, 'Ecole B'),
        new TestFile({ ville: 'Grenoble', notes: null }, 'Ecole C')
    ]);

    beforeEach(() => {
        mockVault = {
            app: {
                setIcon: jest.fn(),
                createFile: jest.fn(async (path: string, content: string) => ({ path, content })),
                getFile: jest.fn(async () => null),
                sendNotice: jest.fn()
            }
        } as any;
    });

    afterEach(() => {
        // Menus et boîtes de dialogue montés sur document.body : purge
        // entre chaque test (sinon les tests se cliquent les menus des
        // instances précédentes)
        document.querySelectorAll('.table-context-menu, .table-save-modal').forEach(el => el.remove());
    });

    test('toCsv : en-têtes + une ligne par fichier, échappement CSV', async () => {
        const table = new DynamicTable(makeFiles() as any, { columns: [...columns] as any }, mockVault as unknown as Vault);
        const csv = await (table as any).toCsv();

        const lines = csv.split('\r\n');
        expect(lines[0]).toBe('\uFEFFNom,Ville,Notes');
        expect(lines[1]).toBe('Ecole A,Grenoble,"Contact, vu sur place"');
        expect(lines[2]).toBe('Ecole B,Chorges,"Dire ""bonjour"""');
        expect(lines[3]).toBe('Ecole C,Grenoble,');
    });

    test('toCsv respecte les filtres actifs', async () => {
        const table = new DynamicTable(makeFiles() as any, { columns: [...columns] as any }, mockVault as unknown as Vault);
        // Filtre texte sur la colonne Ville (index 1) : ne garde que Grenoble
        (table as any).tableData.filters.set(1, 'grenoble');

        const csv = await (table as any).toCsv();
        const lines = csv.split('\r\n');
        // En-tête + Ecole A + Ecole C uniquement
        expect(lines.length).toBe(3);
        expect(csv).toContain('Ecole A');
        expect(csv).not.toContain('Ecole B');
    });

    test('getContainer : bouton d\'export au-dessus de la table', async () => {
        const table = new DynamicTable(makeFiles() as any, { columns: [...columns] as any }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const container = table.getContainer();
        expect(container.classList.contains('dynamic-table-wrapper')).toBe(true);
        const btn = container.querySelector('.table-export-button');
        expect(btn).not.toBeNull();
        expect(container.querySelector('table')).not.toBeNull();
    });

    test('mode inline (getContainer(true)) : bouton d\'export affiché', async () => {
        const table = new DynamicTable(makeFiles() as any, { columns: [...columns] as any }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const container = table.getContainer(true);
        expect(container.querySelector('.table-export-button')).not.toBeNull();
    });

    test('mode fiche : clic droit ouvre un menu "Enregistrer en CSV…"', async () => {
        mockVault.app.listFolders = jest.fn(async () => [
            { path: 'Exports', name: 'Exports' },
            { path: 'Pers', name: 'Pers' }
        ]);
        const table = new DynamicTable(makeFiles() as any, {
            columns: [...columns] as any, title: 'Personnes liées'
        }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const container = table.getContainer(false);
        expect(container.querySelector('.table-export-button')).toBeNull();

        // Clic droit -> menu contextuel (pas d'export direct)
        const tableEl = container.querySelector('table') as HTMLElement;
        tableEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
        await new Promise(resolve => setTimeout(resolve, 20));

        const menu = document.querySelector('.table-context-menu') as HTMLElement;
        expect(menu).not.toBeNull();
        const item = menu.querySelector('.table-context-menu-item') as HTMLElement;
        expect(item.textContent).toContain('Enregistrer en CSV');
        expect(mockVault.app.createFile).not.toHaveBeenCalled();
    });

    test('menu -> boîte de dialogue : choix du dossier et du nom, puis création', async () => {
        mockVault.app.listFolders = jest.fn(async () => [
            { path: 'Exports', name: 'Exports' },
            { path: 'Pers', name: 'Pers' }
        ]);
        const table = new DynamicTable(makeFiles() as any, {
            columns: [...columns] as any, title: 'Personnes liées'
        }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const container = table.getContainer(false);
        const tableEl = container.querySelector('table') as HTMLElement;
        tableEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
        await new Promise(resolve => setTimeout(resolve, 20));

        (document.querySelector('.table-context-menu-item') as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve, 20));

        // Boîte de dialogue : dossier (défaut Exports) + nom prérempli
        const modal = document.querySelector('.table-save-modal') as HTMLElement;
        expect(modal).not.toBeNull();
        const folderSelect = modal.querySelector('.table-save-folder') as HTMLSelectElement;
        const nameInput = modal.querySelector('.table-save-name') as HTMLInputElement;
        expect(folderSelect.value).toBe('Exports');
        expect(nameInput.value).toContain('Personnes liées');
        expect(nameInput.value.endsWith('.csv')).toBe(true);

        // Choisir Pers, valider
        folderSelect.value = 'Pers';
        (modal.querySelector('.table-save-confirm') as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(mockVault.app.createFile).toHaveBeenCalledTimes(1);
        const [path, content] = mockVault.app.createFile.mock.calls[0];
        expect(path.startsWith('Pers/Personnes liées')).toBe(true);
        expect(path.endsWith('.csv')).toBe(true);
        expect(content).toContain('Nom,Ville,Notes');
        expect(mockVault.app.sendNotice).toHaveBeenCalled();
    });

    test('fichier déjà existant : erreur affichée dans la boîte, pas d\'écrasement', async () => {
        mockVault.app.listFolders = jest.fn(async () => [{ path: 'Exports', name: 'Exports' }]);
        const today = new Date().toISOString().split('T')[0];
        mockVault.app.getFile.mockImplementation(async (path: string) =>
            path === `Exports/Personnes liées ${today}.csv` ? { path } : null);
        const table = new DynamicTable(makeFiles() as any, {
            columns: [...columns] as any, title: 'Personnes liées'
        }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const container = table.getContainer(false);
        const tableEl = container.querySelector('table') as HTMLElement;
        tableEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
        await new Promise(resolve => setTimeout(resolve, 20));
        (document.querySelector('.table-context-menu-item') as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve, 20));

        const modal = document.querySelector('.table-save-modal') as HTMLElement;
        (modal.querySelector('.table-save-confirm') as HTMLElement).click();
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(mockVault.app.createFile).not.toHaveBeenCalled();
        const error = modal.querySelector('.table-save-error') as HTMLElement;
        expect(error).not.toBeNull();
        expect(error.textContent).toContain('existe déjà');
        // La boîte reste ouverte pour corriger le nom
        expect(document.querySelector('.table-save-modal')).not.toBeNull();
    });

    test('clic sur le bouton : CSV écrit dans Exports/ avec notice', async () => {
        const table = new DynamicTable(makeFiles() as any, {
            columns: [...columns] as any, title: 'Personnes liées'
        }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const btn = table.getContainer().querySelector('.table-export-button') as HTMLElement;
        btn.click();
        // exportCsv est async : attendre
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(mockVault.app.createFile).toHaveBeenCalledTimes(1);
        const [path, content] = mockVault.app.createFile.mock.calls[0];
        expect(path.startsWith('Exports/Personnes liées')).toBe(true);
        expect(path.endsWith('.csv')).toBe(true);
        expect(content).toContain('Nom,Ville,Notes');
        expect(mockVault.app.sendNotice).toHaveBeenCalled();
    });

    test('nom de fichier dédoublonné si l\'export existe déjà', async () => {
        const today = new Date().toISOString().split('T')[0];
        const existing = `Exports/Personnes liées ${today}.csv`;
        mockVault.app.getFile.mockImplementation(async (path: string) =>
            path === existing ? { path } : null);

        const table = new DynamicTable(makeFiles() as any, {
            columns: [...columns] as any, title: 'Personnes liées'
        }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const btn = table.getContainer().querySelector('.table-export-button') as HTMLElement;
        btn.click();
        await new Promise(resolve => setTimeout(resolve, 50));

        const [path] = mockVault.app.createFile.mock.calls[0];
        expect(path).toBe(`Exports/Personnes liées ${today} (2).csv`);
    });

    describe('boîte de dialogue native « Enregistrer sous »', () => {
        const originalRequire = (globalThis as any).require;
        const originalPicker = (globalThis as any).showSaveFilePicker;

        afterEach(() => {
            if (originalRequire === undefined) { delete (globalThis as any).require; }
            else { (globalThis as any).require = originalRequire; }
            if (originalPicker === undefined) { delete (globalThis as any).showSaveFilePicker; }
            else { (globalThis as any).showSaveFilePicker = originalPicker; }
        });

        const openMenuAndClick = async () => {
            const table = new DynamicTable(makeFiles() as any, {
                columns: [...columns] as any, title: 'Personnes liées'
            }, mockVault as unknown as Vault);
            await new Promise(resolve => setTimeout(resolve, 20));
            const container = table.getContainer(false);
            const tableEl = container.querySelector('table') as HTMLElement;
            tableEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
            await new Promise(resolve => setTimeout(resolve, 20));
            (document.querySelector('.table-context-menu-item') as HTMLElement).click();
            await new Promise(resolve => setTimeout(resolve, 50));
        };

        test('electron : dialog.showSaveDialog + fs.writeFileSync, pas de modale', async () => {
            const writeFileSync = jest.fn();
            (globalThis as any).require = (module: string) => {
                if (module === 'electron') {
                    return {
                        remote: {
                            dialog: {
                                showSaveDialog: jest.fn(async () => ({ canceled: false, filePath: 'C:/Pers/export.csv' }))
                            }
                        }
                    };
                }
                if (module === 'fs') { return { writeFileSync }; }
                return undefined;
            };

            await openMenuAndClick();

            expect(writeFileSync).toHaveBeenCalledTimes(1);
            const [path, content] = writeFileSync.mock.calls[0];
            expect(path).toBe('C:/Pers/export.csv');
            expect(content).toContain('Nom,Ville,Notes');
            expect(document.querySelector('.table-save-modal')).toBeNull();
            expect(mockVault.app.sendNotice).toHaveBeenCalledWith(expect.stringContaining('C:/Pers/export.csv'));
        });

        test('electron : annulation -> rien n\'est écrit, pas de modale', async () => {
            const writeFileSync = jest.fn();
            (globalThis as any).require = (module: string) => {
                if (module === 'electron') {
                    return { remote: { dialog: { showSaveDialog: jest.fn(async () => ({ canceled: true })) } } };
                }
                if (module === 'fs') { return { writeFileSync }; }
                return undefined;
            };

            await openMenuAndClick();

            expect(writeFileSync).not.toHaveBeenCalled();
            expect(mockVault.app.createFile).not.toHaveBeenCalled();
            expect(document.querySelector('.table-save-modal')).toBeNull();
        });

        test('showSaveFilePicker (Chromium) : écriture via le handle, pas de modale', async () => {
            const write = jest.fn(async () => undefined);
            (globalThis as any).showSaveFilePicker = jest.fn(async () => ({
                createWritable: jest.fn(async () => ({ write, close: jest.fn(async () => undefined) }))
            }));

            await openMenuAndClick();

            expect((globalThis as any).showSaveFilePicker).toHaveBeenCalledTimes(1);
            expect(write).toHaveBeenCalledTimes(1);
            expect(write.mock.calls[0][0]).toContain('Nom,Ville,Notes');
            expect(document.querySelector('.table-save-modal')).toBeNull();
        });
    });
});
