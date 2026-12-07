/**
 * @jest-environment jsdom
 *
 * Bug réel (bloc crm-display "Listes contacts.md") : les colonnes à chemin
 * pointé (clients.client, financeurs.contacts...) affichaient le wiki-link
 * BRUT "[[CSC Malraux]]" en texte, sans lien cliquable. getNestedPropertyDisplay
 * tombait sur container.textContent pour les chemins obj.prop simples.
 *
 * Les valeurs [[...]] doivent maintenant être rendues en ancres .file-link
 * cliquables (getFromLink puis app.open), comme les colonnes _fileName.
 */

import { DynamicTable } from '../../src/display/DynamicTable';

describe('DynamicTable - liens de fichiers dans les chemins pointés (clients.client)', () => {
    const mockVault = {
        app: {
            open: jest.fn(),
            setIcon: jest.fn()
        },
        getFromLink: jest.fn()
    } as any;

    class TestAction {
        private data: any;

        constructor(data: any) {
            this.data = data;
        }

        async getPropertyValue(propertyName: string) {
            return this.data ? this.data[propertyName] : undefined;
        }

        getFile() {
            return {
                getName: (withExtension: boolean = true) =>
                    withExtension ? '2024-08-06 - Action test.md' : '2024-08-06 - Action test'
            };
        }

        getProperty() {
            return null;
        }

        getAllProperties() {
            return [];
        }
    }

    beforeEach(() => {
        jest.clearAllMocks();
        mockVault.getFromLink.mockImplementation(async (name: string) => ({
            getPath: () => `Institutions/${name.replace(/^\[\[|\]\]$/g, '')}.md`
        }));
    });

    test('clients.client rend un lien cliquable au lieu du [[...]] brut', async () => {
        const action = new TestAction({
            clients: [
                { client: '[[CSC Malraux]]', contacts: '' }
            ]
        });
        const table = new DynamicTable([action as any], {}, mockVault, undefined);

        const display = await (table as any).getNestedPropertyDisplay(action, 'clients.client');

        const link = display.querySelector('a.file-link');
        expect(link).not.toBeNull();
        expect(link.textContent).toBe('CSC Malraux');
        // Pas de crochets résiduels dans la cellule
        expect(display.textContent).not.toContain('[[');
    });

    test('clic sur le lien : résout le fichier via getFromLink et ouvre via app.open', async () => {
        const action = new TestAction({
            financeurs: [
                { financeur: '[[Lycée de Vizille]]', contacts: '[[Patrick Manuell]]' }
            ]
        });
        const table = new DynamicTable([action as any], {}, mockVault, undefined);

        const display = await (table as any).getNestedPropertyDisplay(action, 'financeurs.financeur');
        const link = display.querySelector('a.file-link') as HTMLAnchorElement;

        link.onclick?.call(link, new MouseEvent('click'));

        // getFromLink et app.open sont asynchrones dans le handler
        await new Promise(resolve => setTimeout(resolve, 0));
        // getFromLink exige le format wiki-link [[Nom]] : sans les
        // crochets, readLinkFile ne matche pas et échoue
        expect(mockVault.getFromLink).toHaveBeenCalledWith('[[Lycée de Vizille]]');
        expect(mockVault.app.open).toHaveBeenCalledWith('Institutions/Lycée de Vizille.md', false);
    });

    test('plusieurs liens dans une même valeur sont tous cliquables (contacts multiples)', async () => {
        const action = new TestAction({
            financeurs: [
                { contacts: '[[Emilie Malvoisin]], [[Christian Masnada]]' }
            ]
        });
        const table = new DynamicTable([action as any], {}, mockVault, undefined);

        const display = await (table as any).getNestedPropertyDisplay(action, 'financeurs.contacts');

        const links = display.querySelectorAll('a.file-link');
        expect(links.length).toBe(2);
        expect(links[0].textContent).toBe('Emilie Malvoisin');
        expect(links[1].textContent).toBe('Christian Masnada');
        // Le séparateur texte est conservé
        expect(display.textContent).toContain(', ');
    });

    test('valeur sans lien : rendu texte inchangé', async () => {
        const action = new TestAction({
            clients: [
                { client: 'CSC Malraux' }
            ]
        });
        const table = new DynamicTable([action as any], {}, mockVault, undefined);

        const display = await (table as any).getNestedPropertyDisplay(action, 'clients.client');

        expect(display.querySelector('a.file-link')).toBeNull();
        expect(display.textContent).toBe('CSC Malraux');
    });

    test('valeur absente : tiret', async () => {
        const action = new TestAction({ clients: [] });
        const table = new DynamicTable([action as any], {}, mockVault, undefined);

        const display = await (table as any).getNestedPropertyDisplay(action, 'clients.client');

        expect(display.textContent).toBe('-');
    });
});
