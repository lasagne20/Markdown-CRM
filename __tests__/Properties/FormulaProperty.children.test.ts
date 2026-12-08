import { Classe } from '../../src/vault/Classe';
import { Vault } from '../../src/vault/Vault';
import { FormulaProperty } from '../../src/properties/FormulaProperty';

// Mock des dépendances
jest.mock('../../src/vault/Classe');
jest.mock('../../src/vault/Vault');

describe('FormulaProperty children', () => {
    let mockVault: jest.Mocked<Vault>;
    let mockClasse: any;
    let childA: any;
    let childB: any;

    beforeEach(() => {
        mockVault = {
            getName: jest.fn().mockReturnValue('TestVault'),
            app: {
                vault: { getName: jest.fn().mockReturnValue('TestVault') },
                setIcon: jest.fn(),
                getUrl: jest.fn((p: string) => `obsidian://open?vault=TestVault&file=${encodeURIComponent(p)}`)
            },
            readLinkFile: jest.fn()
        } as any;

        childA = {
            getName: jest.fn().mockReturnValue('Théo Valex'),
            getAllProperties: jest.fn().mockReturnValue({
                suivie: { name: 'suivie' }
            }),
            getPropertyValue: jest.fn(async (key: string) => {
                if (key === 'suivie') return [{ date: '2026-12-08' }];
                return null;
            })
        };

        childB = {
            getName: jest.fn().mockReturnValue('Pauline Didier'),
            getAllProperties: jest.fn().mockReturnValue({
                suivie: { name: 'suivie' }
            }),
            getPropertyValue: jest.fn(async (key: string) => {
                if (key === 'suivie') return [];
                return null;
            })
        };

        mockClasse = {
            vault: mockVault,
            getName: jest.fn().mockReturnValue('Institution test'),
            getPath: jest.fn().mockReturnValue('Instits/test.md'),
            getVault: jest.fn().mockReturnValue(mockVault),
            findChildren: jest.fn(async () => [childA, childB]),
            getAllProperties: jest.fn().mockReturnValue({
                suivie: { name: 'suivie' },
                dernierContact: { name: 'dernierContact' }
            }),
            getPropertyValue: jest.fn(async (key: string) => {
                if (key === 'suivie') return [{ date: '2026-12-01' }];
                return null;
            }),
            updatePropertyValue: jest.fn()
        };
    });

    test('enfants = valeurs des propriétés de chaque enfant (clés sanitarisées + name)', async () => {
        const prop = new FormulaProperty('test', mockVault, 'enfants.map(e => e.name).join("|")', {
            icon: '', children: true
        });

        const result = await prop.read(mockClasse);
        expect(result).toBe('Théo Valex|Pauline Didier');
        expect(mockClasse.findChildren).toHaveBeenCalled();
        // Les valeurs des enfants sont bien lues depuis leurs propriétés
        expect(childA.getPropertyValue).toHaveBeenCalledWith('suivie');
    });

    test('la formule combine suivie local et enfants -> date max', async () => {
        const formula = `
            let dates = [];
            if (suivie && suivie.length > 0) { dates = suivie.map(e => new Date(e.date)); }
            for (const enfant of (enfants || [])) {
                if (enfant.suivie && enfant.suivie.length > 0) {
                    dates = dates.concat(enfant.suivie.map(e => new Date(e.date)));
                }
            }
            if (dates.length === 0) { return null; }
            let latest = new Date(Math.max.apply(null, dates));
            return latest.toISOString().split('T')[0];
        `;
        const prop = new FormulaProperty('dernierContact', mockVault, formula, {
            icon: '', children: true
        });

        const result = await prop.read(mockClasse);
        // Local 2026-12-01, enfant A 2026-12-08, enfant B vide -> max = enfant A
        expect(result).toBe('2026-12-08');
    });

    test('la propriété portant le nom de la formule est exclue des enfants (pas de récursion)', async () => {
        childA.getAllProperties.mockReturnValue({
            suivie: { name: 'suivie' },
            dernierContact: { name: 'dernierContact' }
        });

        const prop = new FormulaProperty('dernierContact', mockVault, 'enfants.length', {
            icon: '', children: true
        });

        await prop.read(mockClasse);
        // dernierContact (nom de la formule) ne doit pas être lu chez l'enfant
        const readKeys = childA.getPropertyValue.mock.calls.map((c: any[]) => c[0]);
        expect(readKeys).toContain('suivie');
        expect(readKeys).not.toContain('dernierContact');
    });

    test('sans children, findChildren nest pas appelé et enfants est undefined', async () => {
        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const prop = new FormulaProperty('test', mockVault, 'return enfants.length', {
            icon: ''
        });

        const result = await prop.read(mockClasse);
        // enfants n'est pas injecté : ReferenceError -> null
        expect(result).toBeNull();
        expect(mockClasse.findChildren).not.toHaveBeenCalled();
        consoleSpy.mockRestore();
    });

    test('une propriété nommée enfants ne casse pas la formule quand children est actif', async () => {
        mockClasse.getAllProperties.mockReturnValue({
            suivie: { name: 'suivie' },
            enfants: { name: 'enfants' },
            test: { name: 'test' }
        });
        mockClasse.findChildren.mockResolvedValue([childA]);

        const prop = new FormulaProperty('test', mockVault,
            'enfants.length + "-" + properties.enfants', {
            icon: '', children: true
        });

        const result = await prop.read(mockClasse);
        // enfants (données enfants) prime ; la propriété reste via properties.enfants
        expect(result).toBe('1-null');
    });
});
