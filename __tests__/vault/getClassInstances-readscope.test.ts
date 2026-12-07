/**
 * Perf réelle (bloc crm-display "Listes contacts.md") : une condition
 * relatedClass incoming évaluée sur chaque Personne appelle
 * getClassInstances('Action') à chaque fois — chaque appel rescannait le
 * vault complet (listFiles + getFromFile par fichier) : N personnes x
 * 2600 fichiers, le tout sans céder le thread => freeze complet d'Obsidian.
 *
 * getClassInstances est maintenant mémoïsé par classe pour la durée du
 * read scope (un rendu), et cède le thread toutes les 100 occurrences.
 */

import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

describe('Vault.getClassInstances - mémoïsation read scope', () => {
    let vault: Vault;

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);

        const files = [
            { path: 'Actions/a1.md', name: 'a1.md', extension: 'md' },
            { path: 'Actions/a2.md', name: 'a2.md', extension: 'md' },
            { path: 'Notes/n1.md', name: 'n1.md', extension: 'md' }
        ];
        (vault as any).listFiles = jest.fn().mockResolvedValue(files);
        (vault as any).getFromFile = jest.fn().mockImplementation(async (file: any) =>
            file.path.startsWith('Actions')
                ? { getClassName: () => 'Action' }
                : null);
    });

    test('dans un read scope, la 2e lecture d une même classe ne rescanne pas', async () => {
        await vault.withReadScope(async () => {
            const first = await vault.getClassInstances('Action');
            expect(first.length).toBe(2);

            const second = await vault.getClassInstances('Action');
            expect(second.length).toBe(2);
        });

        // 3 fichiers scannés UNE fois, pas deux
        expect((vault as any).getFromFile).toHaveBeenCalledTimes(3);
    });

    test('hors read scope, pas de mémoïsation (données fraîches)', async () => {
        await vault.getClassInstances('Action');
        await vault.getClassInstances('Action');

        expect((vault as any).getFromFile).toHaveBeenCalledTimes(6);
    });

    test('deux classes différentes ont des caches séparés', async () => {
        await vault.withReadScope(async () => {
            await vault.getClassInstances('Action');
            await vault.getClassInstances('Note');
        });

        expect((vault as any).getFromFile).toHaveBeenCalledTimes(6);
    });
});
