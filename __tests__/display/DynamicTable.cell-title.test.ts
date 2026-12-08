import { DynamicTable } from '../../src/display/DynamicTable';
import { Vault } from '../../src/vault/Vault';

// Cellules de table : le titre de la propriété (label .metadata-title
// au-dessus du widget) ne doit PAS apparaître dans la cellule —
// l'en-tête de colonne nomme déjà la donnée, et l'étiquette empilée
// désaligne verticalement la ligne (cf. table "Institutions dans la
// commune" : colonnes État / Interlocuteur plus hautes que les autres).
describe('DynamicTable - pas de titre de propriété dans les cellules', () => {
    let mockVault: Vault;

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

        getProperty(propertyName: string): any {
            return {
                name: propertyName,
                type: 'select',
                // Simule Property.getDisplay : titre de config + widget
                getDisplay: async () => {
                    const field = document.createElement('div');
                    field.classList.add('metadata-field');
                    const title = document.createElement('div');
                    title.classList.add('metadata-title');
                    title.textContent = 'État';
                    field.appendChild(title);
                    const content = document.createElement('div');
                    content.classList.add('metadata-content-line');
                    const btn = document.createElement('span');
                    btn.classList.add('status-btn');
                    btn.textContent = this.data[propertyName] ?? '-';
                    content.appendChild(btn);
                    field.appendChild(content);
                    return field;
                }
            };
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

    beforeEach(() => {
        mockVault = {} as Vault;
    });

    test('les cellules ne contiennent pas de .metadata-title', async () => {
        const file = new TestFile({ etat: 'Pas encore contacté' }, 'Ecole test');

        const config = {
            columns: [
                { name: 'etat', propertyName: 'etat' }
            ]
        };

        const table = new DynamicTable([file as any], config, mockVault);
        // Le constructeur lance buildTableStructure en asynchrone :
        // attendre la fin de l'init sans la relancer
        await new Promise(resolve => setTimeout(resolve, 50));

        const tableEl = (table as any).table as HTMLElement;
        const titles = tableEl.querySelectorAll('.metadata-title');
        expect(titles.length).toBe(0);

        // Le widget de la propriété est toujours là
        const btns = tableEl.querySelectorAll('.status-btn');
        expect(btns.length).toBe(1);
        expect(btns[0].textContent).toBe('Pas encore contacté');
    });
});
