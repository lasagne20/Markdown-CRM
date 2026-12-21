import { PopulateManager } from '../../src/Config/PopulateManager';
import { ClassConfig, PopulateConfig } from '../../src/Config/interfaces';
import { Vault } from '../../src/vault/Vault';
import { mockApp } from '../utils/mocks';

/**
 * Contextual creation: populate entries marked `context` resolve against
 * the note the creation command was invoked from.
 * - mode 'auto': the value is pre-filled from the current note and the
 *   prompt skipped
 * - mode 'current': the prompt stays open, pre-filled with the current
 *   note (selectFile receives defaultValue)
 * In both modes the chain (entry, then fallback links) is walked and the
 * first link accepting the context's class wins.
 */
describe('PopulateManager - context', () => {
    let populateManager: PopulateManager;
    let vault: Vault;
    let selectFile: jest.Mock;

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
        populate: []
    };

    /** Personne-like config: `postes` (ObjectProperty) with a `lieu` fallback */
    const chainedConfig: ClassConfig = {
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
                    poste: {
                        type: 'TextProperty',
                        title: 'Poste',
                        defaultValue: 'Membre'
                    }
                }
            },
            lieu: {
                type: 'FileProperty',
                title: 'Lieu',
                classes: ['Lieu']
            }
        },
        populate: []
    };

    /** Fake class instance of the current note */
    function contextInstance(className: string, name: string): any {
        return {
            constructor: { name: className },
            getFile: () => ({
                getName: (md: boolean) => (md ? `${name}.md` : name),
                getLink: () => `[[Path/${name}|${name}]]`
            })
        };
    }

    function populateWith(context: PopulateConfig[], instance?: any, existing?: { [key: string]: any }) {
        return populateManager.populateProperties(
            { ...tacheConfig, populate: context },
            existing || {},
            instance
        );
    }

    beforeEach(() => {
        vault = new Vault(mockApp(), { vaultPath: './test-vault' } as any);
        populateManager = new PopulateManager(vault);
        // Accepted classes are resolved through the vault (config folder
        // scan is out of scope here). Base classes are always accepted;
        // SousProjet extends Projet.
        jest.spyOn(vault, 'getExtendedClasses').mockImplementation(
            async (baseClasses: string[]) => {
                const subclasses: Record<string, string[]> = { Projet: ['SousProjet'] };
                const extended = [...baseClasses];
                for (const base of baseClasses) {
                    extended.push(...(subclasses[base] || []));
                }
                return extended;
            }
        );
        selectFile = jest.fn().mockResolvedValue({ getLink: () => '[[Choisi|Choisi]]' });
        (vault as any).app.selectFile = selectFile;
    });

    describe("mode 'auto' (pre-fill, prompt skipped)", () => {
        it('pre-fills the link from the current note and skips the prompt', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'auto' }],
                contextInstance('Projet', 'Mon projet')
            );

            expect(values).toEqual({ projet: '[[Path/Mon projet|Mon projet]]' });
            expect(selectFile).not.toHaveBeenCalled();
        });

        it('pre-fills an ObjectProperty entry (first direct FileProperty gets the link)', async () => {
            const values = await populateManager.populateProperties(
                {
                    ...chainedConfig,
                    populate: [{ property: 'postes', title: 'Choisir une institution', context: 'auto' }]
                },
                {},
                contextInstance('Institution', 'Ecole A')
            );

            expect(values).toEqual({
                postes: [
                    {
                        institution: '[[Path/Ecole A|Ecole A]]',
                        poste: 'Membre'
                    }
                ]
            });
            expect(selectFile).not.toHaveBeenCalled();
        });

        it('accepts a class extending a configured class (extended classes)', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'auto' }],
                contextInstance('SousProjet', 'Sous projet')
            );

            expect(values).toEqual({ projet: '[[Path/Sous projet|Sous projet]]' });
            expect(selectFile).not.toHaveBeenCalled();
        });

        it('keeps the normal prompt when the context class is not accepted', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'auto' }],
                contextInstance('Lieu', 'Paris')
            );

            expect(values).toEqual({ projet: '[[Choisi|Choisi]]' });
            expect(selectFile).toHaveBeenCalled();
            expect(selectFile.mock.calls[0][2].defaultValue).toBeUndefined();
        });

        it('pre-fills the fallback link when the context matches only the fallback', async () => {
            const values = await populateManager.populateProperties(
                {
                    ...chainedConfig,
                    populate: [{
                        property: 'postes',
                        title: 'Choisir une institution',
                        context: 'auto',
                        fallback: {
                            property: 'lieu',
                            title: 'Choisir un lieu',
                            context: 'auto'
                        }
                    }]
                },
                {},
                contextInstance('Lieu', 'Paris')
            );

            expect(values).toEqual({ lieu: '[[Path/Paris|Paris]]' });
            // The whole postes chain is skipped: the fallback was
            // resolved from the context, no prompt may remain
            expect(selectFile).not.toHaveBeenCalled();
        });
    });

    describe("mode 'current' (prompt pre-filled with the current note)", () => {
        it('opens the prompt with the current note as default value', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'current' }],
                contextInstance('Projet', 'Mon projet')
            );

            // The prompt ran (user could change the selection): the
            // value comes from selectFile, not from the context
            expect(values).toEqual({ projet: '[[Choisi|Choisi]]' });
            expect(selectFile).toHaveBeenCalledTimes(1);
            expect(selectFile.mock.calls[0][2]).toEqual(
                expect.objectContaining({ defaultValue: 'Mon projet' })
            );
        });

        it('passes the default down to the ObjectProperty prompt', async () => {
            const values = await populateManager.populateProperties(
                {
                    ...chainedConfig,
                    populate: [{ property: 'postes', title: 'Choisir une institution', context: 'current' }]
                },
                {},
                contextInstance('Institution', 'Ecole A')
            );

            expect(selectFile).toHaveBeenCalledTimes(1);
            expect(selectFile.mock.calls[0][2]).toEqual(
                expect.objectContaining({ defaultValue: 'Ecole A' })
            );
            expect(values).toEqual({
                postes: [
                    {
                        institution: '[[Choisi|Choisi]]',
                        poste: 'Membre'
                    }
                ]
            });
        });

        it('opens an empty prompt when the context class is not accepted', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'current' }],
                contextInstance('Lieu', 'Paris')
            );

            expect(values).toEqual({ projet: '[[Choisi|Choisi]]' });
            expect(selectFile.mock.calls[0][2].defaultValue).toBeUndefined();
        });

        it('pre-fills the fallback prompt when the context matches only the fallback', async () => {
            // First prompt (postes) cancelled by the user
            selectFile.mockResolvedValueOnce(null);

            const values = await populateManager.populateProperties(
                {
                    ...chainedConfig,
                    populate: [{
                        property: 'postes',
                        title: 'Choisir une institution',
                        context: 'current',
                        fallback: {
                            property: 'lieu',
                            title: 'Choisir un lieu',
                            context: 'current'
                        }
                    }]
                },
                {},
                contextInstance('Lieu', 'Paris')
            );

            // postes prompted without default (context not accepted),
            // cancelled -> fallback lieu prompted with the default
            expect(selectFile).toHaveBeenCalledTimes(2);
            expect(selectFile.mock.calls[0][2].defaultValue).toBeUndefined();
            expect(selectFile.mock.calls[1][2]).toEqual(
                expect.objectContaining({ defaultValue: 'Paris' })
            );
            expect(values).toEqual({ lieu: '[[Choisi|Choisi]]' });
        });
    });

    describe('common behaviour', () => {
        it('keeps the normal prompt when there is no context', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'current' }]
            );

            expect(values).toEqual({ projet: '[[Choisi|Choisi]]' });
            expect(selectFile.mock.calls[0][2].defaultValue).toBeUndefined();
        });

        it('ignores entries without context (backward compatibility)', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet' }],
                contextInstance('Projet', 'Mon projet')
            );

            expect(values).toEqual({ projet: '[[Choisi|Choisi]]' });
            expect(selectFile.mock.calls[0][2].defaultValue).toBeUndefined();
        });

        it('explicitly provided properties suppress both the prompt and the context', async () => {
            const values = await populateWith(
                [{ property: 'projet', title: 'Choisir le projet', context: 'auto' }],
                contextInstance('Projet', 'Mon projet'),
                { projet: '[[Explicite|Explicite]]' }
            );

            // Explicit properties are merged by the caller (createFile)
            // after populate: here populate resolves nothing, and neither
            // the prompt nor the context may override the explicit value
            expect(values).toEqual({});
            expect(selectFile).not.toHaveBeenCalled();
        });
    });
});
