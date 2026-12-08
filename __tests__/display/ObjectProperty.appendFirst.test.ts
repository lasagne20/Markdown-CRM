/**
 * @jest-environment jsdom
 *
 * appendFirst de bout en bout avec les VRAIES classes : ConfigLoader ->
 * ObjectProperty -> addProperty. Le YAML Institution/Personne/Commune
 * déclare appendFirst: true sur suivie : un nouvel élément doit partir
 * AU DÉBUT du tableau, sinon il s'affiche sous les entrées de même
 * date (tri stable).
 */

import { ConfigLoader } from '../../src/Config/ConfigLoader';

describe('ObjectProperty appendFirst - wiring réel ConfigLoader', () => {
    test('suivie avec appendFirst: true -> addProperty unshift le nouvel élément', async () => {
        const vault: any = {
            app: {
                getSettings: () => ({}),
                setIcon: (el: any) => el,
                open: async () => undefined
            },
            getFromLink: async () => undefined,
            readLinkFile: () => ''
        };
        const loader = new ConfigLoader('' as any, vault);

        const def = loader.createProperty({
            propertyKey: 'suivie',
            type: 'ObjectProperty',
            appendFirst: true,
            properties: {
                date: { propertyKey: 'date', type: 'DateProperty', title: 'Date' },
                description: { propertyKey: 'description', type: 'TextProperty', title: 'Description' }
            }
        } as any) as any;

        expect(def.appendFirst).toBe(true);

        const values = [
            { date: '2026-12-08', description: 'premier du jour' },
            { date: '2026-12-08', description: 'deuxième du jour' }
        ];
        const written: any[] = [];
        await def.addProperty(values, async (v: any) => { written.push(v); }, undefined as any);

        expect(written).toHaveLength(1);
        expect(written[0]).toHaveLength(3);
        // le nouvel élément est EN PREMIER (unshift), pas en fin
        expect(written[0][0].date).not.toBe('premier du jour');
        expect(written[0][1].description).toBe('premier du jour');
        expect(written[0][2].description).toBe('deuxième du jour');
    });
});
