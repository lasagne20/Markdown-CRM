import { DynamicTable } from '../../src/display/DynamicTable';
import { Vault } from '../../src/vault/Vault';

// stripDatePrefix (colonne _fileName) : retire le préfixe de date du
// libellé affiché ("2027-05-31 - Action Marché" -> "Action Marché"),
// le tooltip garde le nom complet, et le filtre texte/filtre de valeurs
// utilisent le même libellé que la cellule.
describe('DynamicTable - stripDatePrefix sur la colonne _fileName', () => {
    let mockVault: Vault;

    class TestFile {
        private fileName: string;

        constructor(fileName: string) {
            this.fileName = fileName;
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

    const buildTable = async (fileName: string, stripDatePrefix?: boolean) => {
        const file = new TestFile(fileName);
        const config = {
            columns: [
                { name: 'Titre', propertyName: '_fileName', stripDatePrefix }
            ]
        };
        const table = new DynamicTable([file as any], config, mockVault);
        await new Promise(resolve => setTimeout(resolve, 50));
        return (table as any).table as HTMLElement;
    };

    beforeEach(() => {
        mockVault = {} as Vault;
    });

    test('le libellé est dépouillé du préfixe de date, pas le tooltip', async () => {
        const tableEl = await buildTable('2027-05-31 - Action Marché de Noël', true);
        const link = tableEl.querySelector('td a.file-link') as HTMLAnchorElement;
        expect(link).toBeTruthy();
        expect(link.textContent).toBe('Action Marché de Noël');
        expect(link.title).toBe('2027-05-31 - Action Marché de Noël');
    });

    test('sans stripDatePrefix : libellé complet (comportement inchangé)', async () => {
        const tableEl = await buildTable('2027-05-31 - Action Marché de Noël');
        const link = tableEl.querySelector('td a.file-link') as HTMLAnchorElement;
        expect(link.textContent).toBe('2027-05-31 - Action Marché de Noël');
    });

    test('nom sans préfixe de date : inchangé', async () => {
        const tableEl = await buildTable('Action Marché de Noël', true);
        const link = tableEl.querySelector('td a.file-link') as HTMLAnchorElement;
        expect(link.textContent).toBe('Action Marché de Noël');
    });

    test('fichier nommé comme une date seule : nom complet conservé', async () => {
        const tableEl = await buildTable('2027-05-31', true);
        const link = tableEl.querySelector('td a.file-link') as HTMLAnchorElement;
        expect(link.textContent).toBe('2027-05-31');
    });
});
