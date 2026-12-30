/**
 * PlaceholderResolver : résolution des templates {a.b.c} dans les configs
 * d'intégration (paths YAML, bodies HTTP, noms de fichiers).
 *
 * Contexte : propriétés de la fiche (institution), résultats des appels
 * précédents (customer, quote), settings (settings.x), options du flow,
 * et valeurs système ({today}).
 */

import { PlaceholderResolver, pickPath } from '../../src/integrations/PlaceholderResolver';

describe('PlaceholderResolver', () => {
    it('résout un chemin simple', () => {
        const resolver = new PlaceholderResolver({ customer: { id: 42 } });
        expect(resolver.resolveString('{customer.id}')).toBe('42');
    });

    it('résout un chemin imbriqué profond', () => {
        const resolver = new PlaceholderResolver({
            institution: { adresse: { ville: 'Grenoble' } }
        });
        expect(resolver.resolveString('{institution.adresse.ville}')).toBe('Grenoble');
    });

    it('résout {settings.x} depuis le contexte settings', () => {
        const resolver = new PlaceholderResolver({ settings: { senderId: 7 } });
        expect(resolver.resolveString('{settings.senderId}')).toBe('7');
    });

    it('résout {today} au format YYYY-MM-DD', () => {
        const resolver = new PlaceholderResolver({});
        const today = new Date().toISOString().split('T')[0];
        expect(resolver.resolveString('{today}')).toBe(today);
    });

    it('retourne une chaîne vide pour une valeur absente', () => {
        const resolver = new PlaceholderResolver({});
        expect(resolver.resolveString('{institution.email}')).toBe('');
    });

    it('garde le texte tel quel quand il n y a pas de placeholder', () => {
        const resolver = new PlaceholderResolver({});
        expect(resolver.resolveString('DUEDATE_30_DAYS')).toBe('DUEDATE_30_DAYS');
    });

    it('mélange texte et placeholders', () => {
        const resolver = new PlaceholderResolver({ customer: { name: 'Mairie de Grenoble' } });
        expect(resolver.resolveString('Devis-2026-001-{customer.name}.pdf')).toBe('Devis-2026-001-Mairie de Grenoble.pdf');
    });

    it('résout récursivement les objets (body HTTP)', () => {
        const resolver = new PlaceholderResolver({
            customer: { id: 42 },
            settings: { senderId: 7 },
            options: { sendEmail: true }
        });
        const body = resolver.resolveObject({
            type: 'quote',
            customer: '{customer.id}',
            sender: '{settings.senderId}',
            send_email: '{options.sendEmail}',
            constant: 'DUEDATE_30_DAYS',
            nested: [{ name: '{customer.id}' }]
        });
        expect(body).toEqual({
            type: 'quote',
            customer: '42',
            sender: '7',
            send_email: 'true',
            constant: 'DUEDATE_30_DAYS',
            nested: [{ name: '42' }]
        });
    });
});

describe('pickPath', () => {
    it('extrait un chemin simple', () => {
        expect(pickPath({ access: 'abc' }, 'access')).toBe('abc');
    });

    it('extrait un élément de tableau results[0]', () => {
        const data = { results: [{ id: 1 }, { id: 2 }] };
        expect(pickPath(data, 'results[0]')).toEqual({ id: 1 });
    });

    it('retourne null pour un chemin absent', () => {
        expect(pickPath({ results: [] }, 'results[0]')).toBeNull();
        expect(pickPath({}, 'access')).toBeNull();
    });

    it('extrait un chemin imbriqué dans un tableau', () => {
        const data = { message: { content: 'Bonjour' } };
        expect(pickPath(data, 'message.content')).toBe('Bonjour');
    });
});

describe('PlaceholderResolver - arithmétique inline', () => {
    const resolver = new PlaceholderResolver({
        quote: {
            subtotal: 560,
            subtotal_without_global_discount: 1400,
            tax_amount: 112
        }
    });

    it('{a - b} : soustraction entre deux champs numériques', () => {
        expect(resolver.resolveString('{quote.subtotal_without_global_discount - quote.subtotal}')).toBe('840');
    });

    it('{a + b} : addition entre deux champs numériques', () => {
        expect(resolver.resolveString('{quote.subtotal + quote.tax_amount}')).toBe('672');
    });

    it('un champ manquant -> résolution normale (chaîne vide)', () => {
        expect(resolver.resolveString('{quote.unknown - quote.subtotal}')).toBe('');
    });

    it('un champ non numérique -> résolution normale', () => {
        const r = new PlaceholderResolver({ a: 'foo', b: 'bar' });
        expect(r.resolveString('{a - b}')).toBe('');
    });

    it('les placeholders simples restent inchangés', () => {
        expect(resolver.resolveString('{quote.subtotal}')).toBe('560');
    });
});
