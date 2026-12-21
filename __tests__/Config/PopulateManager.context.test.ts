import { PopulateManager } from '../../src/Config/PopulateManager';
import { ClassConfig } from '../../src/Config/interfaces';
import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

/**
 * Contextual creation: populate entries marked `context: current` are
 * pre-filled from the note the creation command was invoked from. The
 * prompt is skipped when the current note's class is accepted by the
 * property; otherwise the normal prompt (and its fallback) applies.
 */
describe('PopulateManager - context: current', () => {
    let populateManager: PopulateManager;
    let vault: Vault;

    /** Class config of a "Tache" whose parent link is the property `projet` */
    const tacheConfig: ClassConfig = {
        className: 'Tache',
        classIcon: 'square-check',
        properties: {
            projet: {
                type: 'FileProperty',
                title: 'Projet',
                classes: ['Projet', 'Institution']
            },
            titre: {
                type: 'TextProperty',
                title: 'Titre'
            }
        },
        populate: [
            { property: 'projet', title: 'Choisir le projet', context: 'current' }
        ]
    };

    /** Class config of a "Personne" whose link is an ObjectProperty `postes` */
    const personneConfig: ClassConfig = {
        className: 'Personne',
        classIcon: 'user',
        properties: {
            postes: {
                type: 'ObjectProperty',
                title: 'Postes',
                properties: {
                    institution: {
                        type: 'FileProperty',
                        title: 'Institution',
                        classes: ['Institution']
                    },
                    role: {
                        type: 'TextProperty',
                        title: 'Role',
                        defaultValue: 'Membre'
                    }
                }
            }
        },
        populate: [
            { property: 'postes', title: 'Choisir une institution', context: 'current' }
        ]
    };

    /** Fake class instance of the current note */
    function contextInstance(className: string, link: string): any {
        return {
            constructor: { name: className },
            getFile: () => ({ getLink: () => link })
        };
    }

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
        populateManager = new PopulateManager(vault);
        // Accepted classes are resolved through the vault (config folder
        // scan is out of scope here)
        jest.spyOn(vault, 'getExtendedClasses').mockResolvedValue(['Projet', 'SousProjet', 'Institution']);
    });

    it('pre-fills the link from the current note and skips the prompt', async () => {
        const selectFile = jest.fn();
        (vault as any).app.selectFile = selectFile;

        const values = await populateManager.populateProperties(
            tacheConfig,
            {},
            contextInstance('Projet', '[[Projets/Mon projet|Mon projet]]')
        );

        expect(values).toEqual({
            projet: '[[Projets/Mon projet|Mon projet]]'
        });
        expect(selectFile).not.toHaveBeenCalled();
    });

    it('keeps the normal prompt when there is no context', async () => {
        (vault as any).app.selectFile = jest.fn().mockResolvedValue({
            getLink: () => '[[Autre projet|Autre projet]]'
        });

        const values = await populateManager.populateProperties(tacheConfig, {});

        expect(values).toEqual({
            projet: '[[Autre projet|Autre projet]]'
        });
    });

    it('keeps the normal prompt when the context class is not accepted', async () => {
        const selectFile = jest.fn().mockResolvedValue({
            getLink: () => '[[Autre projet|Autre projet]]'
        });
        (vault as any).app.selectFile = selectFile;

        const values = await populateManager.populateProperties(
            tacheConfig,
            {},
            contextInstance('Lieu', '[[Lieux/Paris|Paris]]')
        );

        expect(values).toEqual({
            projet: '[[Autre projet|Autre projet]]'
        });
        expect(selectFile).toHaveBeenCalled();
    });

    it('accepts a class extending a configured class (extended classes)', async () => {
        (vault as any).app.selectFile = jest.fn();

        const values = await populateManager.populateProperties(
            tacheConfig,
            {},
            contextInstance('SousProjet', '[[Projets/Sous projet|Sous projet]]')
        );

        expect(values).toEqual({
            projet: '[[Projets/Sous projet|Sous projet]]'
        });
        expect((vault as any).app.selectFile).not.toHaveBeenCalled();
    });

    it('pre-fills an ObjectProperty entry (first direct FileProperty gets the link)', async () => {
        (vault as any).app.selectFile = jest.fn();

        const values = await populateManager.populateProperties(
            personneConfig,
            {},
            contextInstance('Institution', '[[Institutions/Ecole A|Ecole A]]')
        );

        expect(values).toEqual({
            postes: [
                {
                    institution: '[[Institutions/Ecole A|Ecole A]]',
                    role: 'Membre'
                }
            ]
        });
        expect((vault as any).app.selectFile).not.toHaveBeenCalled();
    });

    it('explicitly provided properties suppress both the prompt and the context', async () => {
        const selectFile = jest.fn();
        (vault as any).app.selectFile = selectFile;

        const values = await populateManager.populateProperties(
            tacheConfig,
            { projet: '[[Explicite|Explicite]]' },
            contextInstance('Projet', '[[Projets/Mon projet|Mon projet]]')
        );

        // Explicit properties are merged by the caller (createFile) after
        // populate: here populate resolves nothing, and neither the prompt
        // nor the context may override the explicit value
        expect(values).toEqual({});
        expect(selectFile).not.toHaveBeenCalled();
    });

    it('ignores entries without context: current (backward compatibility)', async () => {
        const config: ClassConfig = {
            ...tacheConfig,
            populate: [
                { property: 'projet', title: 'Choisir le projet' }
            ]
        };
        const selectFile = jest.fn().mockResolvedValue({
            getLink: () => '[[Autre projet|Autre projet]]'
        });
        (vault as any).app.selectFile = selectFile;

        const values = await populateManager.populateProperties(
            config,
            {},
            contextInstance('Projet', '[[Projets/Mon projet|Mon projet]]')
        );

        expect(values).toEqual({
            projet: '[[Autre projet|Autre projet]]'
        });
        expect(selectFile).toHaveBeenCalled();
    });
});
