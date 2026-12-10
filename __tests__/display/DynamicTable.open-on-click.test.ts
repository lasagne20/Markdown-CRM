/**
 * @jest-environment jsdom
 *
 * Colonnes "fiche" des DynamicTable :
 * - hideFileName : la table n'ajoute PAS automatiquement la colonne
 *   "Fichier" (_fileName) quand aucune colonne ne la déclare — une
 *   colonne nom calculé (ex: `nom` d'Action) la remplace.
 * - openFileOnClick : la cellule entière ouvre la fiche (clic),
 *   Ctrl+clic = nouvel onglet. Les ancres inopérantes du display
 *   (href brut des propriétés calculées) sont neutralisées.
 */

import { DynamicTable } from '../../src/display/DynamicTable';

describe('DynamicTable - hideFileName et openFileOnClick', () => {
    let openMock: jest.Mock;

    class TestFile {
        async getPropertyValue(propertyName: string): Promise<any> {
            return propertyName === 'nom' ? 'Marché de Noël' : null;
        }

        getProperty(propertyName: string): any {
            if (propertyName !== 'nom') { return null; }
            return {
                getDisplay: async () => {
                    const field = document.createElement('div');
                    // Structure d'un display de formule : un <a> au href
                    // brut (le nom), tel que LinkProperty le produit
                    const anchor = document.createElement('a');
                    anchor.className = 'field-link';
                    anchor.href = 'Marché de Noël';
                    anchor.textContent = 'Marché de Noël';
                    field.appendChild(anchor);
                    return field;
                }
            };
        }

        getFile(): any {
            return {
                getName: (withExtension?: boolean) =>
                    withExtension ? '2027-05-31 - Action - Marché de Noël.md' : '2027-05-31 - Action - Marché de Noël',
                name: '2027-05-31 - Action - Marché de Noël.md',
                basename: '2027-05-31 - Action - Marché de Noël'
            };
        }

        getPath(): string {
            return 'test/2027-05-31 - Action - Marché de Noël.md';
        }

        getName(): string {
            return '2027-05-31 - Action - Marché de Noël';
        }
    }

    beforeEach(() => {
        openMock = jest.fn().mockResolvedValue(undefined);
    });

    const buildTable = async (config: any) => {
        const vault = { app: { open: openMock, setIcon: jest.fn() } } as any;
        const table = new DynamicTable([new TestFile() as any], config, vault);
        await new Promise(resolve => setTimeout(resolve, 50));
        return (table as any).table as HTMLElement;
    };

    test('sans hideFileName : la colonne Fichier est ajoutée automatiquement (comportement inchangé)', async () => {
        const tableEl = await buildTable({
            columns: [{ name: 'Titre', propertyName: 'nom' }]
        });
        const headers = Array.from(tableEl.querySelectorAll('thead th'))
            .map(th => th.textContent ?? '');
        expect(headers.some(h => h.includes('Fichier'))).toBe(true);
    });

    test('hideFileName : pas de colonne Fichier ajoutée automatiquement', async () => {
        const tableEl = await buildTable({
            hideFileName: true,
            columns: [{ name: 'Titre', propertyName: 'nom', openFileOnClick: true }]
        });
        // Première rangée de l'en-tête uniquement (la seconde contient
        // les filtres, aussi en th)
        const headers = Array.from(tableEl.querySelectorAll('thead tr:first-child th'))
            .map(th => th.textContent ?? '');
        expect(headers.some(h => h.includes('Fichier'))).toBe(false);
        expect(headers).toHaveLength(1);
    });

    test('openFileOnClick : clic sur la cellule ouvre la fiche (même onglet)', async () => {
        const tableEl = await buildTable({
            hideFileName: true,
            columns: [{ name: 'Titre', propertyName: 'nom', openFileOnClick: true }]
        });
        const td = tableEl.querySelector('tbody td') as HTMLElement;
        expect(td).toBeTruthy();
        // L'ancre au href brut est neutralisée : le clic passe par la cellule
        expect(td.querySelector('a')).toBeNull();
        expect(td.querySelector('span.field-link')).toBeTruthy();

        td.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(openMock).toHaveBeenCalledWith(
            'test/2027-05-31 - Action - Marché de Noël.md', false
        );
    });

    test('openFileOnClick : Ctrl+clic ouvre dans un nouvel onglet', async () => {
        const tableEl = await buildTable({
            hideFileName: true,
            columns: [{ name: 'Titre', propertyName: 'nom', openFileOnClick: true }]
        });
        const td = tableEl.querySelector('tbody td') as HTMLElement;
        td.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(openMock).toHaveBeenCalledWith(
            'test/2027-05-31 - Action - Marché de Noël.md', true
        );
    });
});
