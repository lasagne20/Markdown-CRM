/**
 * @jest-environment jsdom
 *
 * Valeurs "$entry.<propriete>" dans les conditions des FileProperty /
 * MultiFileProperty imbriqués dans une ObjectProperty : la valeur est lue
 * sur l'ENTRÉE en cours d'édition (ex: le picker contacts de l'entrée
 * clients ne propose que les personnes de l'institution client de cette
 * même entrée).
 */

import { ConditionManager } from '../../src/Config/ConditionManager';
import { FileProperty } from '../../src/properties/FileProperty';
import { ObjectProperty } from '../../src/properties/ObjectProperty';

const makePersonne = (institution: string) => ({
    getProperty: (name: string) => {
        if (name === 'postes') {
            return { read: async () => [{ institution }] };
        }
        return undefined;
    }
});

describe('ConditionManager - valeurs $entry', () => {
    let manager: ConditionManager;

    beforeEach(() => {
        manager = new ConditionManager({} as any);
    });

    test('contains $entry.client : compare le postes.institution au client de l\'entrée', async () => {
        const result = await manager.evaluateCondition(
            { property: 'postes.institution', type: 'contains', value: '$entry.client' } as any,
            makePersonne('[[Ecole saint didier]]') as any,
            undefined,
            { client: '[[Ecole saint didier]]' } as any
        );
        expect(result).toBe(true);
    });

    test('personne d\'une autre institution ne passe pas la condition', async () => {
        const result = await manager.evaluateCondition(
            { property: 'postes.institution', type: 'contains', value: '$entry.client' } as any,
            makePersonne('[[Autre école]]') as any,
            undefined,
            { client: '[[Ecole saint didier]]' } as any
        );
        expect(result).toBe(false);
    });

    test('sans entryContext, $entry ne résout rien (condition fausse)', async () => {
        const result = await manager.evaluateCondition(
            { property: 'postes.institution', type: 'contains', value: '$entry.client' } as any,
            makePersonne('[[Ecole saint didier]]') as any
        );
        expect(result).toBe(false);
    });

    test('createValidationFunction reçoit l\'entryContext', async () => {
        const validation = manager.createValidationFunction(
            [{ property: 'postes.institution', type: 'contains', value: '$entry.client' }] as any,
            undefined,
            { client: '[[Ecole saint didier]]' }
        );
        expect(await validation(makePersonne('[[Ecole saint didier]]') as any)).toBe(true);
        expect(await validation(makePersonne('[[Lycée ailleurs]]') as any)).toBe(false);
    });
});

describe('FileProperty - entryContext injecté dans le picker', () => {
    test('handleIconClick passe l\'entryContext à createValidationFunction', async () => {
        const manager = new ConditionManager({} as any);
        const spy = jest.spyOn(manager, 'createValidationFunction');
        const vault: any = {
            conditionManager: manager,
            getExtendedClasses: jest.fn(async (classes: string[]) => classes),
            app: {
                selectFile: jest.fn(async () => null),
                setIcon: jest.fn()
            }
        };

        const prop = new FileProperty('contacts', vault, ['Personne'], {
            conditions: [{ property: 'postes.institution', type: 'contains', value: '$entry.client' }] as any
        });
        (prop as any).entryContext = { client: '[[Ecole saint didier]]' };

        await prop.handleIconClick(jest.fn(), { target: null } as any, undefined);

        expect(spy).toHaveBeenCalledWith(
            (prop as any).conditions,
            undefined,
            { client: '[[Ecole saint didier]]' }
        );
        spy.mockRestore();
    });
});

describe('ObjectProperty - entryContext posé sur les sous-propriétés au rendu', () => {
    test('chaque entrée rendue expose son objet au sous-Property (entryContext)', () => {
        const vault: any = { app: { setIcon: jest.fn() } };
        const sub: any = {
            name: 'contacts',
            fillDisplay: jest.fn(() => document.createElement('span')),
            createFieldContainer: () => {
                const d = document.createElement('div');
                d.classList.add('metadata-field');
                return d;
            }
        };
        const obj = new ObjectProperty('clients', vault, { contacts: sub });
        const entry1 = { client: '[[Ecole A]]' };
        const entry2 = { client: '[[Ecole B]]' };

        const host = document.createElement('div');
        document.body.appendChild(host);
        host.appendChild(obj.fillDisplay([entry1, entry2], async () => {}));

        // Le dernier rendu expose la dernière entrée ; chaque appel de
        // fillDisplay a reçu la valeur de l'entrée courante
        expect((sub as any).entryContext).toEqual(entry2);
        expect(sub.fillDisplay).toHaveBeenCalledTimes(2);
        document.body.removeChild(host);
    });
});
