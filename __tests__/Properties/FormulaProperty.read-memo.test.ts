/**
 * @jest-environment jsdom
 */

import { Classe } from '../../src/vault/Classe';
import { Vault } from '../../src/vault/Vault';
import { FormulaProperty } from '../../src/properties/FormulaProperty';

// Mock des dépendances
jest.mock('../../src/vault/Classe');
jest.mock('../../src/vault/Vault');

/**
 * Latence d'affichage : un rendu de page évalue la même formule plusieurs
 * fois (re-rendus partiels, ~4 console.log "Calculating dernierContact"
 * par ouverture de page). La formule doit être mémoïsée pour la durée du
 * rendu (read scope). Seules les formules write=false sont cachées : une
 * formule write=true suit les changements de valeurs en continu.
 */
describe('FormulaProperty - mémo par rendu (read scope)', () => {
    let mockFile: jest.Mocked<Classe>;
    let mockVault: any;
    let execCount: number;

    const COUNTING_FORMULA = 'globalThis.__formulaExecCount = (globalThis.__formulaExecCount || 0) + 1; return globalThis.__formulaExecCount;';

    beforeEach(() => {
        delete (globalThis as any).__formulaExecCount;
        execCount = 0;

        mockVault = {
            getName: jest.fn().mockReturnValue('TestVault'),
            app: {},
            readLinkFile: jest.fn(),
            beginReadScope: jest.fn(),
            endReadScope: jest.fn()
        };

        mockFile = {
            vault: mockVault,
            getName: jest.fn().mockReturnValue('TestFile'),
            getPath: jest.fn().mockReturnValue('Test.md'),
            getAllProperties: jest.fn(),
            getPropertyValue: jest.fn(),
            updateMetadata: jest.fn(),
            updatePropertyValue: jest.fn(),
            getVault: jest.fn().mockReturnValue(mockVault)
        } as any;

        jest.clearAllMocks();
    });

    it('deux lectures dans le même read scope n exécutent la formule qu une fois', async () => {
        mockFile.getAllProperties.mockReturnValue({ montant: { name: 'montant' } as any });
        mockFile.getPropertyValue.mockResolvedValue(10);

        const formula = new FormulaProperty('total', mockVault, COUNTING_FORMULA);

        // Simuler un read scope actif sur le vault mocké
        mockVault.getReadScopeCache = jest.fn().mockImplementation(() => {
            return mockVault.__cache && mockVault.__cache.has('formula:Test.md:total')
                ? mockVault.__cache.get('formula:Test.md:total')
                : undefined;
        });
        mockVault.setReadScopeCache = jest.fn().mockImplementation((key: string, value: any) => {
            mockVault.__cache = mockVault.__cache || new Map();
            mockVault.__cache.set(key, value);
        });

        const first = await formula.read(mockFile);
        const second = await formula.read(mockFile);

        expect(first).toBe(1);
        // Servi par le cache : même valeur, une seule exécution
        expect(second).toBe(1);
        expect((globalThis as any).__formulaExecCount).toBe(1);
    });

    it('hors read scope (pas de cache), chaque lecture exécute la formule', async () => {
        mockFile.getAllProperties.mockReturnValue({ montant: { name: 'montant' } as any });
        mockFile.getPropertyValue.mockResolvedValue(10);

        // Pas de getReadScopeCache sur le mock → pas de cache (comme un appel hors rendu)
        const formula = new FormulaProperty('total', mockVault, COUNTING_FORMULA);

        const first = await formula.read(mockFile);
        const second = await formula.read(mockFile);

        expect(first).toBe(1);
        expect(second).toBe(2);
    });

    it('une formule write=true n est jamais cachée (elle suit les valeurs)', async () => {
        mockFile.getAllProperties.mockReturnValue({ montant: { name: 'montant' } as any });
        mockFile.getPropertyValue.mockImplementation(async (key: string) => {
            if (key === 'total') return null;
            return 10;
        });

        mockVault.getReadScopeCache = jest.fn().mockReturnValue(undefined);
        mockVault.setReadScopeCache = jest.fn();

        const formula = new FormulaProperty('total', mockVault, COUNTING_FORMULA, { icon: '', static: true, write: true });

        await formula.read(mockFile);
        await formula.read(mockFile);

        // write=true : chaque lecture exécute (le cache ne doit jamais être consulté ni rempli)
        expect(mockVault.getReadScopeCache).not.toHaveBeenCalled();
        expect((globalThis as any).__formulaExecCount).toBe(2);
    });
});
