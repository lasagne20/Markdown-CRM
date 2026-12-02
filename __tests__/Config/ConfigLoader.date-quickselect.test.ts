/**
 * Découplage quickSelect / defaultValue pour DateProperty.
 *
 * Historiquement, ConfigLoader passait config.defaultValue comme liste de
 * boutons de sélection rapide (quickSelectIcons) : defaultValue "today" avait
 * pour effet de bord d'afficher un bouton "aujourd'hui" sous le champ. Les deux
 * notions sont distinctes :
 * - defaultValue : valeur écrite à la création du fichier
 * - quickSelect : boutons de sélection rapide sous le champ date
 */

import { ConfigLoader } from '../../src/Config/ConfigLoader';
import { DateProperty } from '../../src/properties/DateProperty';

describe('ConfigLoader - DateProperty quickSelect vs defaultValue', () => {
    let vault: any;
    let configLoader: ConfigLoader;

    beforeEach(() => {
        vault = {
            settings: { personalName: 'Léo' },
            getPersonalName: () => 'Léo',
            app: {
                setIcon: jest.fn()
            }
        } as any;

        configLoader = new ConfigLoader('', vault);
    });

    it('quickSelect cree les boutons sans defaultValue', () => {
        const property = configLoader.createProperty({
            propertyKey: 'date',
            type: 'DateProperty',
            quickSelect: ['yesterday', 'today', 'tomorrow']
        } as any) as DateProperty;

        expect((property as any).quickSelectIcons).toEqual(['yesterday', 'today', 'tomorrow']);
    });

    it('quickSelect accepte une valeur unique (string)', () => {
        const property = configLoader.createProperty({
            propertyKey: 'date',
            type: 'DateProperty',
            quickSelect: 'today'
        } as any) as DateProperty;

        expect((property as any).quickSelectIcons).toEqual(['today']);
    });

    it('defaultValue ne cree plus de bouton', () => {
        const property = configLoader.createProperty({
            propertyKey: 'date',
            type: 'DateProperty',
            defaultValue: 'today'
        } as any) as DateProperty;

        // Plus de bouton crée par le defaultValue
        expect((property as any).quickSelectIcons).toEqual([]);
        // Mais la valeur par défaut reste transmise à la propriété
        expect((property as any).default).toBe('today');
    });

    it('defaultValue et quickSelect coexistent independamment', () => {
        const property = configLoader.createProperty({
            propertyKey: 'date',
            type: 'DateProperty',
            defaultValue: 'today',
            quickSelect: ['yesterday', 'today']
        } as any) as DateProperty;

        expect((property as any).quickSelectIcons).toEqual(['yesterday', 'today']);
        expect((property as any).default).toBe('today');
    });

    it('sans quickSelect ni defaultValue : aucun bouton', () => {
        const property = configLoader.createProperty({
            propertyKey: 'date',
            type: 'DateProperty'
        } as any) as DateProperty;

        expect((property as any).quickSelectIcons).toEqual([]);
    });
});
