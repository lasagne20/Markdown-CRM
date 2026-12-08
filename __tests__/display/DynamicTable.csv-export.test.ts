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

    test('mode fiche (getContainer(false)) : pas de bouton, export au clic droit', async () => {
        const table = new DynamicTable(makeFiles() as any, {
            columns: [...columns] as any, title: 'Personnes liées'
        }, mockVault as unknown as Vault);
        await new Promise(resolve => setTimeout(resolve, 20));

        const container = table.getContainer(false);
        expect(container.querySelector('.table-export-button')).toBeNull();

        // Clic droit sur la table -> export CSV
        const tableEl = container.querySelector('table') as HTMLElement;
        tableEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(mockVault.app.createFile).toHaveBeenCalledTimes(1);
        const [path] = mockVault.app.createFile.mock.calls[0];
        expect(path.endsWith('.csv')).toBe(true);
        expect(mockVault.app.sendNotice).toHaveBeenCalled();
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
});
