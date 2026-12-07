import { Classe } from '../../src/vault/Classe';
import { Vault } from '../../src/vault/Vault';
import { FormulaProperty } from '../../src/properties/FormulaProperty';

// Mock des dépendances
jest.mock('../../src/vault/Classe');
jest.mock('../../src/vault/Vault');

/**
 * Bug réel (Institution.yaml) : une NameProperty nommée "name" fait
 * échouer TOUTES les formules de la classe. Le wrapper généré par read()
 * déclarait `const name = "<nom du fichier>"` puis déstructurait toutes
 * les propriétés en variables : `const { name, suivie, ... } = properties`
 * re-déclarait `name` → SyntaxError: Identifier 'name' has already been
 * declared → la formule renvoie null silencieusement.
 *
 * Les identifiants réservés du wrapper (vault, file, properties, name) ne
 * doivent pas pouvoir entrer en collision avec les noms de propriétés.
 */
describe('FormulaProperty - collisions de noms réservés', () => {
    let mockFile: jest.Mocked<Classe>;
    let mockVault: jest.Mocked<Vault>;

    beforeEach(() => {
        mockVault = {
            getName: jest.fn().mockReturnValue('TestVault'),
            app: {},
            readLinkFile: jest.fn()
        } as any;

        mockFile = {
            vault: mockVault,
            getName: jest.fn(),
            getAllProperties: jest.fn(),
            getPropertyValue: jest.fn(),
            updateMetadata: jest.fn(),
            updatePropertyValue: jest.fn(),
            getVault: jest.fn().mockReturnValue(mockVault)
        } as any;

        jest.clearAllMocks();
    });

    it('une propriété nommée "name" ne fait pas échouer la formule (bug Institution)', async () => {
        // Institution : name (NameProperty), suivie (ObjectProperty), dernierContact (formula)
        mockFile.getAllProperties.mockReturnValue({
            name: { name: 'name' } as any,
            suivie: { name: 'suivie' } as any,
            dernierContact: { name: 'dernierContact' } as any
        });
        mockFile.getName.mockReturnValue('SIEL territoire energie Loire');
        mockFile.getPropertyValue.mockImplementation(async (key: string) => {
            if (key === 'name') return 'SIEL territoire energie Loire';
            if (key === 'suivie') return [
                { date: '2025-01-10', description: 'appel' },
                { date: '2025-03-02', description: 'mail' }
            ];
            return null;
        });

        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const dernierContact = new FormulaProperty('dernierContact', mockVault,
                `if (suivie && suivie.length > 0) {
                    let dates = suivie.map(entry => new Date(entry.date));
                    let latestDate = new Date(Math.max.apply(null, dates));
                    return latestDate.toISOString().split('T')[0];
                } else {
                    return null;
                }`);

            const result = await dernierContact.read(mockFile);

            // Avant le fix : SyntaxError "Identifier 'name' has already been
            // declared", read() renvoyait null.
            expect(result).toBe('2025-03-02');
        } finally {
            errorSpy.mockRestore();
        }
    });

    it('"name" dans une formule vaut la valeur de la propriété quand elle existe', async () => {
        mockFile.getAllProperties.mockReturnValue({
            name: { name: 'name' } as any,
            test: { name: 'test' } as any
        });
        mockFile.getName.mockReturnValue('Nom du fichier');
        mockFile.getPropertyValue.mockImplementation(async (key: string) => {
            if (key === 'name') return 'Valeur de la propriété';
            return null;
        });

        const formula = new FormulaProperty('test', mockVault, 'name');
        const result = await formula.read(mockFile);

        expect(result).toBe('Valeur de la propriété');
    });

    it('"name" dans une formule vaut le nom du fichier quand la propriété n existe pas', async () => {
        mockFile.getAllProperties.mockReturnValue({
            test: { name: 'test' } as any
        });
        mockFile.getName.mockReturnValue('Nom du fichier');

        const formula = new FormulaProperty('test', mockVault, 'name');
        const result = await formula.read(mockFile);

        expect(result).toBe('Nom du fichier');
    });

    it('une propriété nommée "properties" ou "vault" ne casse pas le wrapper', async () => {
        mockFile.getAllProperties.mockReturnValue({
            properties: { name: 'properties' } as any,
            vault: { name: 'vault' } as any,
            montant: { name: 'montant' } as any,
            test: { name: 'test' } as any
        });
        mockFile.getName.mockReturnValue('Test');
        mockFile.getPropertyValue.mockImplementation(async (key: string) => {
            if (key === 'properties') return 'prop-value';
            if (key === 'vault') return 'vault-value';
            if (key === 'montant') return 42;
            return null;
        });

        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const formula = new FormulaProperty('test', mockVault, 'montant * 2');
            const result = await formula.read(mockFile);

            expect(result).toBe(84);
        } finally {
            errorSpy.mockRestore();
        }
    });

    it('les clés non identifiants JS (tirets) sont exclues de la déstructure mais restent lisibles', async () => {
        mockFile.getAllProperties.mockReturnValue({
            'prochaine-relance': { name: 'prochaine-relance' } as any,
            montant: { name: 'montant' } as any,
            test: { name: 'test' } as any
        });
        mockFile.getName.mockReturnValue('Test');
        mockFile.getPropertyValue.mockImplementation(async (key: string) => {
            if (key === 'prochaine-relance') return '2025-06-01';
            if (key === 'montant') return 10;
            return null;
        });

        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            // La formule ne peut pas référencer prochainerelance (nom avec
            // tiret), mais doit pouvoir lire properties["prochaine-relance"]
            const formula = new FormulaProperty('test', mockVault,
                'montant + (properties["prochaine-relance"] ? 5 : 0)');
            const result = await formula.read(mockFile);

            expect(result).toBe(15);
        } finally {
            errorSpy.mockRestore();
        }
    });
});
