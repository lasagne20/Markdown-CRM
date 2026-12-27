/**
 * Recherche SIRET (API Recherche d'entreprises) + enrichissement du
 * client IpaidThat (adresse, SIRET) depuis la fiche Institution.
 *
 * - lookupCompany : flow générique "company.search" avec normalisation
 *   via map ({item.*} appliqué à chaque élément du tableau pické)
 * - generateQuote : customerData (depuis params ou résolu depuis la
 *   note Institution liée) enrichit customer.create ; un client
 *   existant est mis à jour via customer.update (PATCH)
 */

import { IntegrationManager } from '../../src/integrations/IntegrationManager';
import { IntegrationConfigLoader } from '../../src/integrations/IntegrationConfigLoader';
import { resolveCustomerData } from '../../src/integrations/IntegrationManager';

const IPAIDTHAT_YAML = `
name: IpaidThat
type: invoicing
enabled: true
settings:
  refreshToken:
    label: Refresh token
    type: secret
auth:
  type: jwt-refresh
  token: refreshToken
  refresh:
    method: POST
    url: https://auth.example.com/refresh/
    body:
      refresh: "{token}"
    extract: access
  header:
    Authorization: "Bearer {access}"
http:
  baseUrl: https://api.example.com/inv/api/v5
operations:
  customer:
    match:
      method: GET
      path: /customers/
      query:
        external_id: "{externalId}"
      pick: results[0]
    create:
      method: POST
      path: /customers/
      body:
        name: "{institution.name}"
        email: "{institution.email}"
        external_id: "{externalId}"
        address: "{customerData.address}"
        zip_code: "{customerData.zip}"
        city: "{customerData.city}"
        siret: "{customerData.siret}"
    update:
      method: PATCH
      path: /customers/{customer.id}/
      body:
        address: "{customerData.address}"
        zip_code: "{customerData.zip}"
        city: "{customerData.city}"
        siret: "{customerData.siret}"
  quote:
    create:
      method: POST
      path: /invoices/
      body:
        type: quote
        customer: "{customer.id}"
    validate:
      method: POST
      path: /invoices/{quote.id}/validate/
    pdf:
      method: GET
      path: /invoices/{quote.id}/pdf/
      response: binary
    preview:
      method: GET
      path: /invoices/{quote.id}/preview_html/
      response: html
    delete:
      method: DELETE
      path: /invoices/{quote.id}/
  sender:
    list:
      method: GET
      path: /senders/
  line:
    create:
      method: POST
      path: /invoicesimpleitems/
      body:
        invoice: "{quote.id}"
        name: "{name}"
        unit_price: "{unitPrice}"
`;

const RECHERCHE_YAML = `
name: RechercheEntreprises
type: custom
enabled: true
http:
  baseUrl: https://recherche-entreprises.api.gouv.fr
operations:
  company:
    search:
      method: GET
      path: /search
      query:
        q: "{query}"
      pick: results
      map:
        name: "{item.nom_complet}"
        siret: "{item.siege.siret}"
        siren: "{item.siren}"
        address: "{item.siege.adresse}"
        zip: "{item.siege.code_postal}"
        city: "{item.siege.libelle_commune}"
`;

const buildManager = () => {
    const files = [
        { path: 'cfg/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' },
        { path: 'cfg/Integrations/RechercheEntreprises.yaml', basename: 'RechercheEntreprises', extension: 'yaml' }
    ];
    const contents: Record<string, string> = {
        IpaidThat: IPAIDTHAT_YAML,
        RechercheEntreprises: RECHERCHE_YAML
    };

    const calls: { method: string; url: string; body?: any; query?: any }[] = [];
    const routes: { match: (c: any) => boolean; respond: () => any }[] = [];
    const transport = {
        request: jest.fn(async (req: any) => {
            calls.push({ method: req.method, url: req.url, body: req.body, query: req.query });
            for (const route of routes) {
                if (route.match({ method: req.method, url: req.url })) {
                    return route.respond();
                }
            }
            return { status: 404, data: {} };
        })
    };

    const app: any = {
        listFiles: jest.fn().mockResolvedValue(files),
        readFile: jest.fn().mockImplementation(async (file: any) => contents[file.basename] ?? null),
        getSetting: jest.fn().mockImplementation((key: string) =>
            key === 'integrations.IpaidThat.refreshToken' ? 'REFRESH_X' : undefined)
    };
    const vault: any = { app };

    const loader = new IntegrationConfigLoader('cfg/Integrations', vault);
    const manager = new IntegrationManager(app, loader, transport as any);

    return { manager, app, calls, routes };
};

describe('IntegrationManager - lookupCompany (SIRET)', () => {
    it('normalise les résultats via map ({item.*})', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push({
            match: c => c.url === 'https://recherche-entreprises.api.gouv.fr/search',
            respond: () => ({
                status: 200,
                data: {
                    total_results: 1,
                    results: [
                        {
                            siren: '216901234',
                            nom_complet: 'MAIRIE DE GRENOBLE',
                            siege: {
                                siret: '21690123400013',
                                adresse: '1 PLACE VERDUN',
                                code_postal: '38000',
                                libelle_commune: 'GRENOBLE'
                            }
                        }
                    ]
                }
            })
        });

        const candidates = await manager.executeFlow('RechercheEntreprises', 'lookupCompany', {
            query: 'Mairie de Grenoble'
        });

        expect(calls[0].query).toEqual({ q: 'Mairie de Grenoble' });
        expect(candidates).toEqual([
            {
                name: 'MAIRIE DE GRENOBLE',
                siren: '216901234',
                siret: '21690123400013',
                address: '1 PLACE VERDUN',
                zip: '38000',
                city: 'GRENOBLE'
            }
        ]);
    });

    it('erreur explicite sans operation company.search', async () => {
        const { manager } = buildManager();
        await expect(manager.executeFlow('IpaidThat', 'lookupCompany', { query: 'x' }))
            .rejects.toThrow(/company\.search/);
    });
});

describe('IntegrationManager - enrichissement client (customerData)', () => {
    it('customer.create reçoit siret et adresse depuis customerData explicite', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'GET' && c.url.endsWith('/customers/'), respond: () => ({ status: 200, data: { count: 0, results: [] } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/customers/'), respond: () => ({ status: 201, data: { id: 42, name: 'MAIRIE DE GRENOBLE' } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoices/'), respond: () => ({ status: 201, data: { id: 77, status: 'draft' } }) }
        );

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: { getPropertyValue: async () => '[[Instits/Mairie de Grenoble]]' },
            with: { customer: 'institution' },
            customerData: { siret: '21690123400013', address: '1 PLACE VERDUN', zip: '38000', city: 'GRENOBLE' },
            lines: []
        });

        const create = calls.find(c => c.method === 'POST' && c.url.endsWith('/customers/'));
        expect(create?.body).toMatchObject({
            name: 'Mairie de Grenoble',
            external_id: '[[Instits/Mairie de Grenoble]]',
            siret: '21690123400013',
            address: '1 PLACE VERDUN',
            zip_code: '38000',
            city: 'GRENOBLE'
        });
    });

    it('client existant : PATCH via customer.update au lieu de create', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            {
                match: c => c.method === 'GET' && c.url.endsWith('/customers/'),
                respond: () => ({ status: 200, data: { count: 1, results: [{ id: 42, name: 'MAIRIE DE GRENOBLE' }] } })
            },
            {
                match: c => c.method === 'PATCH' && c.url.endsWith('/customers/42/'),
                respond: () => ({ status: 200, data: { id: 42 } })
            },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoices/'), respond: () => ({ status: 201, data: { id: 78, status: 'draft' } }) }
        );

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: { getPropertyValue: async () => '[[Instits/Mairie de Grenoble]]' },
            with: { customer: 'institution' },
            customerData: { siret: '21690123400013', address: '1 PLACE VERDUN', zip: '38000', city: 'GRENOBLE' },
            lines: []
        });

        const patch = calls.find(c => c.method === 'PATCH' && c.url.endsWith('/customers/42/'));
        expect(patch?.body).toMatchObject({
            siret: '21690123400013',
            address: '1 PLACE VERDUN',
            zip_code: '38000',
            city: 'GRENOBLE'
        });
        expect(calls.filter(c => c.method === 'POST' && c.url.endsWith('/customers/'))).toHaveLength(0);
    });

    it('customerData résolu automatiquement depuis la note Institution liée', async () => {
        const { manager, app, calls, routes } = buildManager();

        app.getFile = jest.fn().mockResolvedValue({
            path: 'Instits/Mairie de Grenoble.md', basename: 'Mairie de Grenoble.md'
        });
        app.getMetadata = jest.fn().mockResolvedValue({
            siret: '21690123400013',
            adresse: '1 Place Verdun',
            email: 'mairie@grenoble.fr'
        });

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'GET' && c.url.endsWith('/customers/'), respond: () => ({ status: 200, data: { count: 0, results: [] } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/customers/'), respond: () => ({ status: 201, data: { id: 42 } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoices/'), respond: () => ({ status: 201, data: { id: 79, status: 'draft' } }) }
        );

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: { getPropertyValue: async () => '[[Instits/Mairie de Grenoble]]' },
            with: { customer: 'institution' },
            lines: []
        });

        expect(app.getFile).toHaveBeenCalledWith('Instits/Mairie de Grenoble.md');
        const create = calls.find(c => c.method === 'POST' && c.url.endsWith('/customers/'));
        expect(create?.body).toMatchObject({
            name: 'Mairie de Grenoble',
            email: 'mairie@grenoble.fr',
            siret: '21690123400013',
            address: '1 Place Verdun'
        });
    });
});

describe('resolveCustomerData - lecture de la note liée', () => {
    it('retourne null pour un lien introuvable', async () => {
        const app: any = {
            getFile: jest.fn().mockResolvedValue(null)
        };
        const data = await resolveCustomerData(app, '[[Inconnu]]');
        expect(data).toBeNull();
    });

    it('gère les liens avec alias et sans extension', async () => {
        const app: any = {
            getFile: jest.fn().mockResolvedValue({ path: 'Instits/Mairie.md' }),
            getMetadata: jest.fn().mockResolvedValue({ siret: '123' })
        };
        const data = await resolveCustomerData(app, '[[Instits/Mairie|La Mairie]]');
        expect(app.getFile).toHaveBeenCalledWith('Instits/Mairie.md');
        expect(data?.siret).toBe('123');
        // L'alias du wikilink prime pour le nom affichable
        expect(data?.name).toBe('La Mairie');
    });
});
