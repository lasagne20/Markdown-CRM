/**
 * @jest-environment jsdom
 *
 * Property.getDisplay : le title de l'item display prime, mais sans
 * lui, le title déclaré dans la config de la propriété doit
 * s'afficher (au lieu d'être écrasé par "").
 */

import { ConfigLoader } from '../../src/Config/ConfigLoader';

describe('Property.getDisplay - title de la propriété préservé', () => {
    test('propriété avec title en config : le titre s\'affiche même sans title sur l\'item display', async () => {
        const vault: any = {
            app: { getSettings: () => ({}), setIcon: (el: any) => el, open: async () => undefined },
            getFromLink: async () => undefined
        };
        const loader = new ConfigLoader('' as any, vault);
        const prop = loader.createProperty({
            propertyKey: 'priorite',
            type: 'RatingProperty',
            title: 'Priorité',
            tooltip: 'Priorité'
        } as any) as any;

        expect(prop.title).toBe('Priorité');

        const classe: any = {
            getPropertyValue: async () => '',
            updatePropertyValue: async () => undefined
        };

        // rendu comme un item display SANS title (le cas des lignes
        // du display Institution) : le titre de la config doit rester
        const el = await prop.getDisplay(classe, { staticMode: false, title: '' } as any);
        expect(el.querySelector('.metadata-title')?.textContent).toBe('Priorité');

        // avec un title d'item, il prime
        const el2 = await prop.getDisplay(classe, { staticMode: false, title: 'Priorité commerciale' } as any);
        expect(el2.querySelector('.metadata-title')?.textContent).toBe('Priorité commerciale');
    });
});
