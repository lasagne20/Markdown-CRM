/**
 * resolvePropertyValue : résolution d'une valeur de propriété sur une
 * fiche, avec repli sur property.read() pour les propriétés calculées
 * (FormulaProperty, RangeDateProperty derivedFrom...) qui ne vivent
 * jamais dans les métadonnées.
 *
 * Ce motif était dupliqué dans AgendaDisplay (titre, couleur parent.),
 * DynamicTable (colonnes) et NumberDisplay (sommes/comptages) : ces
 * widgets appellent désormais l'utilitaire partagé.
 */
import { resolvePropertyValue } from '../../src/utils/resolvePropertyValue';

/** Fiche synthétique : getPropertyValue lit props, getProperty lit defs */
function makeFiche(
    props: Record<string, any> = {},
    defs: Record<string, any> = {}
) {
    return {
        name: 'Action',
        getName: () => 'Action',
        getPropertyValue: async (p: string) => props[p] ?? null,
        getProperty: (p: string) => defs[p] ?? null
    };
}

describe('resolvePropertyValue', () => {
    it('métadonnée non vide : retournée telle quelle, read() jamais appelé', async () => {
        const read = jest.fn(async () => 'from read');
        const fiche = makeFiche({ nom: 'Valeur métadonnée' }, { nom: { read } });
        await expect(resolvePropertyValue(fiche, 'nom')).resolves.toBe('Valeur métadonnée');
        expect(read).not.toHaveBeenCalled();
    });

    it('métadonnée vide : repli sur property.read() (formule)', async () => {
        const fiche = makeFiche({}, { nom: { read: async () => 'Marché de Noël' } });
        await expect(resolvePropertyValue(fiche, 'nom')).resolves.toBe('Marché de Noël');
    });

    it('métadonnée vide (chaîne vide) : repli sur read()', async () => {
        const fiche = makeFiche({ nom: '' }, { nom: { read: async () => 'Dérivée' } });
        await expect(resolvePropertyValue(fiche, 'nom')).resolves.toBe('Dérivée');
    });

    it('métadonnée tableau vide : repli sur read() (sémantique NumberDisplay)', async () => {
        const fiche = makeFiche({ clients: [] }, { clients: { read: async () => ['a', 'b'] } });
        await expect(resolvePropertyValue(fiche, 'clients')).resolves.toEqual(['a', 'b']);
    });

    it('read() qui jette : erreur avalée, valeur d\'origine (null) retournée', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const fiche = makeFiche({}, { nom: { read: async () => { throw new Error('boom'); } } });
        await expect(resolvePropertyValue(fiche, 'nom')).resolves.toBeNull();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it('read() vide : retombe sur la valeur d\'origine', async () => {
        const fiche = makeFiche({}, { nom: { read: async () => '' } });
        await expect(resolvePropertyValue(fiche, 'nom')).resolves.toBeNull();
    });

    it('pas de définition de propriété : métadonnée brute', async () => {
        const fiche = makeFiche({ montant: 150 });
        await expect(resolvePropertyValue(fiche, 'montant')).resolves.toBe(150);
        await expect(resolvePropertyValue(fiche, 'inconnu')).resolves.toBeNull();
    });

    it('fiche sans getPropertyValue/getProperty : null sans erreur', async () => {
        await expect(resolvePropertyValue({}, 'nom')).resolves.toBeNull();
        await expect(resolvePropertyValue(null, 'nom')).resolves.toBeNull();
    });
});
