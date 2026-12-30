/**
 * IntegrationManager : orchestration des flows par capability.
 *
 * invoicing : generateQuote (find-or-create client, devis draft, lignes),
 * validateQuote (validation, PDF, attachement financeurs.devis + iptId)
 * llm : chat (POST, extraction, retour du texte)
 *
 * Le transport HTTP est injecté (requestUrl côté plugin) ; les settings
 * sont lus via app.getSetting("integrations.<outil>.<clé>").
 */

import { IntegrationManager } from '../../src/integrations/IntegrationManager';
import { IntegrationConfigLoader } from '../../src/integrations/IntegrationConfigLoader';

const IPAIDTHAT_YAML = `
name: IpaidThat
type: invoicing
enabled: true

settings:
  refreshToken:
    label: Refresh token
    type: secret
  senderId:
    label: Billing profile ID
    type: number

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
  on401: refresh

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
  quote:
    create:
      method: POST
      path: /invoices/
      body:
        type: quote
        customer: "{customer.id}"
        sender: "{settings.senderId}"
        issue_date: "{today}"
        global_discount_wording: "{discount.label}"
        global_discount_type: "{discount.type}"
        global_discount_tax_type: "{discount.taxType}"
        global_discount_value: "{discount.percent}"
    validate:
      method: POST
      path: /invoices/{quote.id}/validate/
      body:
        send_email: "{options.sendEmail}"
        email_addresses: "{options.emails}"
        include_quote_validation_link: true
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
        quantity: "{quantity}"
        tax_percent: "{taxPercent}"
        additional_info: "{description}"

result:
  pdfFolder: "Documents/Facturation"
  pdfName: "Devis-{quote.invoice_number}-{customer.name}.pdf"
  attach:
    property: financeurs
    entryMatch: financeur
    field: devis
    idField: iptId
`;

const OLLAMA_YAML = `
name: Ollama
type: llm
enabled: true

settings:
  model:
    label: Model
    type: text
    default: llama3

auth:
  type: static-key

http:
  baseUrl: http://localhost:11434

operations:
  chat:
    method: POST
    path: /api/chat
    body:
      model: "{settings.model}"
      prompt: "{prompt}"
    extract: message.content
`;

const buildManager = () => {
    const files = [
        { path: 'cfg/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' },
        { path: 'cfg/Integrations/Ollama.yaml', basename: 'Ollama', extension: 'yaml' }
    ];
    const contents: Record<string, string> = { IpaidThat: IPAIDTHAT_YAML, Ollama: OLLAMA_YAML };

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
        getSetting: jest.fn().mockImplementation((key: string) => {
            if (key === 'integrations.IpaidThat.refreshToken') { return 'REFRESH_X'; }
            if (key === 'integrations.IpaidThat.senderId') { return 7; }
            if (key === 'integrations.Ollama.model') { return 'mistral'; }
            return undefined;
        }),
        createFile: jest.fn().mockResolvedValue({ path: 'whatever' })
    };
    const vault: any = { app };

    const loader = new IntegrationConfigLoader('cfg/Integrations', vault);
    const manager = new IntegrationManager(app, loader, transport as any);

    return { manager, transport, app, calls, routes };
};

const buildInstance = () => ({
    getPropertyValue: jest.fn().mockImplementation(async (name: string) => {
        if (name === 'institution') { return '[[Mairie de Grenoble]]'; }
        if (name === 'financeurs') {
            return [
                { financeur: '[[Mairie de Grenoble]]', montant: 500 },
                { financeur: '[[Conseil départemental]]', montant: 200 }
            ];
        }
        return undefined;
    }),
    updatePropertyValue: jest.fn().mockResolvedValue(undefined)
});

describe('IntegrationManager - invoicing', () => {
    it('generateQuote : find-or-create client, devis draft, lignes', async () => {
        const { manager, calls, routes, transport } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'ACCESS_1' } }) },
            { match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 200, data: { count: 0, results: [] } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 201, data: { id: 42, name: 'Mairie de Grenoble' } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoices/', respond: () => ({ status: 201, data: { id: 77, type: 'quote', status: 'draft' } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoicesimpleitems/', respond: () => ({ status: 201, data: { id: 1 } }) }
        );

        const instance = buildInstance();
        const result = await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: 'institution' },
            lines: [
                { name: 'Atelier scolaire', unitPrice: '500.00', quantity: '1', taxPercent: '20' }
            ]
        });

        // Client créé avec external_id = valeur brute de la propriété institution
        // (email vide -> champ omis : l'API attend l'absence, pas "")
        const createCustomer = calls.find(c => c.url.endsWith('/customers/') && c.method === 'POST');
        expect(createCustomer?.body).toEqual({
            name: 'Mairie de Grenoble',
            external_id: '[[Mairie de Grenoble]]'
        });

        // Devis draft avec customer.id et settings.senderId
        const createQuote = calls.find(c => c.url.endsWith('/invoices/') && c.method === 'POST');
        expect(createQuote?.body).toMatchObject({
            type: 'quote',
            customer: '42',
            sender: '7'
        });

        // Ligne liée au devis
        const createLine = calls.find(c => c.url.endsWith('/invoicesimpleitems/'));
        expect(createLine?.body).toMatchObject({
            invoice: '77',
            name: 'Atelier scolaire',
            unit_price: '500.00',
            quantity: '1',
            tax_percent: '20'
        });

        expect(result.quote.id).toBe(77);
        expect(result.quote.status).toBe('draft');
        expect(result.customer.id).toBe(42);
        expect(transport.request).toHaveBeenCalled();
    });

    it('generateQuote : réutilise un client existant (pas de POST /customers/)', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'ACCESS_1' } }) },
            { match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 200, data: { count: 1, results: [{ id: 42, name: 'Mairie de Grenoble' }] } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoices/'), respond: () => ({ status: 201, data: { id: 78, status: 'draft' } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoicesimpleitems/'), respond: () => ({ status: 201, data: { id: 2 } }) }
        );

        const instance = buildInstance();
        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: 'institution' },
            lines: [{ name: 'Ligne', unitPrice: '100', quantity: '1', taxPercent: '0' }]
        });

        expect(calls.filter(c => c.method === 'POST' && c.url.endsWith('/customers/'))).toHaveLength(0);
    });

    it('re-tente une fois après un 401 (refresh puis retry)', async () => {
        const { manager, calls, routes } = buildManager();

        let firstGet = true;
        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'ACCESS_2' } }) },
            {
                match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/customers/',
                respond: () => {
                    if (firstGet) { firstGet = false; return { status: 401, data: { detail: 'expired' } }; }
                    return { status: 200, data: { count: 1, results: [{ id: 42 }] } };
                }
            },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoices/'), respond: () => ({ status: 201, data: { id: 79, status: 'draft' } }) }
        );

        const instance = buildInstance();
        const result = await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: 'institution' },
            lines: []
        });

        expect(result.customer.id).toBe(42);
        // Deux refreshs : initial + après 401
        const refreshes = calls.filter(c => c.url === 'https://auth.example.com/refresh/');
        expect(refreshes).toHaveLength(2);
        const gets = calls.filter(c => c.method === 'GET' && c.url.endsWith('/customers/'));
        expect(gets).toHaveLength(2);
    });

    it('validateQuote : valide, télécharge le PDF, l attache à financeurs[].devis avec iptId', async () => {
        const { manager, app, calls, routes } = buildManager();
        const pdfBytes = new Uint8Array([1, 2, 3, 4]);

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'ACCESS_1' } }) },
            {
                match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/validate/',
                respond: () => ({ status: 200, data: { id: 77, status: 'validated', invoice_number: 'DEV-2026-001' } })
            },
            {
                match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/pdf/',
                respond: () => ({ status: 200, bytes: pdfBytes })
            }
        );

        const instance = buildInstance();
        const result = await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 77 },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: { sendEmail: false, emails: '' }
        });

        // Validation avec include_quote_validation_link: true (obligatoire devis)
        const validateCall = calls.find(c => c.url.endsWith('/invoices/77/validate/'));
        expect(validateCall?.body).toMatchObject({
            send_email: 'false',
            include_quote_validation_link: true
        });

        // PDF écrit dans le vault avec le nom résolu
        expect(app.createFile).toHaveBeenCalledWith(
            'Documents/Facturation/Devis-DEV-2026-001-Mairie de Grenoble.pdf',
            pdfBytes
        );

        // Entrée financeur mise à jour : devis + iptId
        expect(instance.updatePropertyValue).toHaveBeenCalledTimes(1);
        const [prop, value] = instance.updatePropertyValue.mock.calls[0];
        expect(prop).toBe('financeurs');
        expect(value).toEqual([
            { financeur: '[[Mairie de Grenoble]]', montant: 500, devis: 'Documents/Facturation/Devis-DEV-2026-001-Mairie de Grenoble.pdf', iptId: 77 },
            { financeur: '[[Conseil départemental]]', montant: 200 }
        ]);

        expect(result.quote.invoice_number).toBe('DEV-2026-001');
        expect(result.pdfPath).toBe('Documents/Facturation/Devis-DEV-2026-001-Mairie de Grenoble.pdf');
    });

    it('validateQuote : crée une entrée financeur si aucune ne matche', async () => {
        const { manager, routes } = buildManager();
        const pdfBytes = new Uint8Array([9]);

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.url.endsWith('/invoices/80/validate/'), respond: () => ({ status: 200, data: { id: 80, invoice_number: 'DEV-2026-002' } }) },
            { match: c => c.url.endsWith('/invoices/80/pdf/'), respond: () => ({ status: 200, bytes: pdfBytes }) }
        );

        const instance = buildInstance();
        instance.getPropertyValue = jest.fn().mockImplementation(async (name: string) => {
            if (name === 'institution') { return '[[Mairie de Grenoble]]'; }
            return [{ financeur: '[[Autre institution]]', montant: 100 }];
        });

        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 80 },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {}
        });

        const [, value] = instance.updatePropertyValue.mock.calls[0];
        expect(value).toHaveLength(2);
        expect(value[1]).toMatchObject({
            financeur: '[[Mairie de Grenoble]]',
            devis: 'Documents/Facturation/Devis-DEV-2026-002-Mairie de Grenoble.pdf',
            iptId: 80
        });
    });
});

describe('IntegrationManager - llm', () => {
    it('chat : POST avec prompt, extraction message.content', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push({
            match: c => c.url === 'http://localhost:11434/api/chat',
            respond: () => ({ status: 200, data: { message: { content: 'Résumé généré' } } })
        });

        const result = await manager.executeFlow('Ollama', 'chat', {
            with: {},
            prompt: 'Résume cette action'
        });

        expect(calls[0].body).toMatchObject({
            model: 'mistral',
            prompt: 'Résume cette action'
        });
        expect(result).toBe('Résumé généré');
    });
});

describe('IntegrationManager - flows previewQuote et deleteQuote (modal)', () => {
    it('previewQuote : retourne le HTML de l aperçu du draft', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            {
                match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/preview_html/',
                respond: () => ({ status: 200, data: '<html>Devis</html>' })
            }
        );

        const html = await manager.executeFlow('IpaidThat', 'previewQuote', {
            quote: { id: 77 }
        });

        expect(html).toBe('<html>Devis</html>');
        const previewCall = calls.find(c => c.url.endsWith('/invoices/77/preview_html/'));
        expect(previewCall?.method).toBe('GET');
    });

    it('deleteQuote : supprime le draft (retour à l édition)', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            {
                match: c => c.method === 'DELETE' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/',
                respond: () => ({ status: 204, data: '' })
            }
        );

        const result = await manager.executeFlow('IpaidThat', 'deleteQuote', {
            quote: { id: 77 }
        });

        expect(result).toBe(true);
        const deleteCall = calls.find(c => c.method === 'DELETE' && c.url.endsWith('/invoices/77/'));
        expect(deleteCall).toBeDefined();
    });

    it('previewQuote : erreur explicite si l opération preview n est pas configurée', async () => {
        const noPreviewVault: any = {
            app: {
                listFiles: jest.fn().mockResolvedValue([
                    { path: 'cfg/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' }
                ]),
                readFile: jest.fn().mockImplementation(async () => IPAIDTHAT_YAML.replace(/    preview:\n[\s\S]*?\n    delete:/, '    delete:')),
                getSetting: jest.fn().mockReturnValue('X')
            }
        };
        const loader = new IntegrationConfigLoader('cfg/Integrations', noPreviewVault);
        const manager = new IntegrationManager(noPreviewVault.app, loader, { request: async () => ({ status: 200, data: {} }) } as any);

        await expect(manager.executeFlow('IpaidThat', 'previewQuote', {
            quote: { id: 77 }
        })).rejects.toThrow(/preview/);
    });
});

describe('IntegrationManager - customerLink explicite (client sélectionné dans le modal)', () => {
    it('generateQuote : customerLink passe avant la lecture de la propriété', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 200, data: { count: 0, results: [] } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 201, data: { id: 42, name: 'Conseil départemental' } }) },
            { match: c => c.method === 'POST' && c.url.endsWith('/invoices/'), respond: () => ({ status: 201, data: { id: 81, status: 'draft' } }) }
        );

        const instance = buildInstance();
        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: 'financeurs.financeur' },
            customerLink: '[[Pers/Conseil départemental]]',
            lines: []
        });

        const createCustomer = calls.find(c => c.method === 'POST' && c.url.endsWith('/customers/'));
        expect(createCustomer?.body).toMatchObject({
            name: 'Conseil départemental',
            external_id: '[[Pers/Conseil départemental]]'
        });
    });

    it('validateQuote : customerLink sert de valeur de comparaison pour l attachement', async () => {
        const { manager, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.url.endsWith('/invoices/90/validate/'), respond: () => ({ status: 200, data: { id: 90, invoice_number: 'DEV-2026-003' } }) },
            { match: c => c.url.endsWith('/invoices/90/pdf/'), respond: () => ({ status: 200, bytes: new Uint8Array([1]) }) }
        );

        const instance = buildInstance();
        instance.getPropertyValue = jest.fn().mockResolvedValue([
            { financeur: '[[Autre]]', montant: 1 },
            { financeur: '[[Mairie de Grenoble]]', montant: 2 }
        ]);

        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'financeurs.financeur' },
            customerLink: '[[Mairie de Grenoble]]',
            quote: { id: 90 },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {}
        });

        const [prop, value] = instance.updatePropertyValue.mock.calls[0];
        expect(prop).toBe('financeurs');
        const updated = value.find((e: any) => e.financeur === '[[Mairie de Grenoble]]');
        expect(updated.devis).toBe('Documents/Facturation/Devis-DEV-2026-003-Mairie de Grenoble.pdf');
        expect(updated.iptId).toBe(90);
    });
});

describe('IntegrationManager - corps HTTP robustes', () => {
    it('omet les champs du body qui résolvent en chaîne vide (sender non configuré)', async () => {
        const files = [
            { path: 'cfg/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' }
        ];
        const app: any = {
            listFiles: jest.fn().mockResolvedValue(files),
            readFile: jest.fn().mockImplementation(async (f: any) => f.basename === 'IpaidThat' ? IPAIDTHAT_YAML : null),
            // senderId absent des settings -> "{settings.senderId}" -> ""
            getSetting: jest.fn().mockImplementation((key: string) =>
                key === 'integrations.IpaidThat.refreshToken' ? 'REFRESH_X' : undefined)
        };
        const calls: any[] = [];
        const transport = {
            request: jest.fn(async (req: any) => {
                calls.push(req);
                if (req.url === 'https://auth.example.com/refresh/') {
                    return { status: 200, data: { access: 'A' } };
                }
                if (req.method === 'GET' && req.url.endsWith('/customers/')) {
                    return { status: 200, data: { count: 1, results: [{ id: 42, name: 'Mairie de Grenoble' }] } };
                }
                if (req.method === 'POST' && req.url.endsWith('/invoices/')) {
                    return { status: 201, data: { id: 95, status: 'draft' } };
                }
                return { status: 404, data: {} };
            })
        };
        const loader = new IntegrationConfigLoader('cfg/Integrations', { app } as any);
        const manager = new IntegrationManager(app, loader, transport as any);

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: buildInstance(),
            with: { customer: 'institution' },
            customerLink: '[[Mairie de Grenoble]]',
            lines: []
        });

        const createQuote = calls.find(c => c.method === 'POST' && c.url.endsWith('/invoices/'));
        expect(createQuote?.body).toEqual({
            type: 'quote',
            customer: '42',
            issue_date: expect.any(String)
            // pas de clé "sender" : résolu en "" -> omis
        });
        expect(createQuote?.body).not.toHaveProperty('sender');
    });

    it('inclut le détail de la réponse API dans l erreur HTTP', async () => {
        const { manager, routes } = buildManager();
        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'GET' && c.url.endsWith('/customers/'), respond: () => ({ status: 200, data: { count: 1, results: [{ id: 42 }] } }) },
            {
                match: c => c.method === 'POST' && c.url.endsWith('/invoices/'),
                respond: () => ({
                    status: 400,
                    data: { sender: ['A valid integer is required.'] }
                })
            }
        );

        await expect(manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: buildInstance(),
            with: { customer: 'institution' },
            lines: []
        })).rejects.toThrow(/sender.*valid integer|valid integer.*sender/);
    });
});

describe('IntegrationManager - listSenders (profils de facturation)', () => {
    it('retourne la liste des profils de facturation', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            {
                match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/senders/',
                respond: () => ({
                    status: 200,
                    data: [{ id: 123, profile_name: 'Profil principal' }, { id: 456, profile_name: 'Antenne' }]
                })
            }
        );

        const senders = await manager.executeFlow('IpaidThat', 'listSenders', {});

        expect(senders).toEqual([
            { id: 123, profile_name: 'Profil principal' },
            { id: 456, profile_name: 'Antenne' }
        ]);
    });

    it('erreur explicite sans operation sender.list', async () => {
        const noSenderVault: any = {
            app: {
                listFiles: jest.fn().mockResolvedValue([
                    { path: 'cfg/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' }
                ]),
                readFile: jest.fn().mockImplementation(async () => IPAIDTHAT_YAML.replace(/  sender:\n    list:\n[\s\S]*?\n  line:/, '  line:')),
                getSetting: jest.fn().mockReturnValue('X')
            }
        };
        const loader = new IntegrationConfigLoader('cfg/Integrations', noSenderVault);
        const manager = new IntegrationManager(noSenderVault.app, loader, { request: async () => ({ status: 200, data: {} }) } as any);

        await expect(manager.executeFlow('IpaidThat', 'listSenders', {}))
            .rejects.toThrow(/sender\.list/);
    });
});

describe('IntegrationManager - remise globale et descriptions de lignes', () => {
    const pushRoutes = (routes: any[]) => {
        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 200, data: { count: 0, results: [] } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 201, data: { id: 42 } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoices/', respond: () => ({ status: 201, data: { id: 77, status: 'draft' } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoicesimpleitems/', respond: () => ({ status: 201, data: { id: 1 } }) }
        );
    };

    it('generateQuote : params.discount remonte dans le body du devis (remise globale)', async () => {
        const { manager, calls, routes } = buildManager();
        pushRoutes(routes);

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: buildInstance(),
            with: { customer: 'institution' },
            discount: {
                label: 'Co-financement par TE38 de 60%',
                percent: '60',
                type: 'PERCENTS',
                taxType: 'HT'
            },
            lines: [{ name: 'Animation', unitPrice: '500', quantity: '1', taxPercent: '20' }]
        });

        const createQuote = calls.find(c => c.url.endsWith('/invoices/') && c.method === 'POST');
        expect(createQuote?.body).toMatchObject({
            global_discount_wording: 'Co-financement par TE38 de 60%',
            global_discount_type: 'PERCENTS',
            global_discount_tax_type: 'HT',
            global_discount_value: '60'
        });
    });

    it('generateQuote : sans discount, les champs de remise globale sont omis', async () => {
        const { manager, calls, routes } = buildManager();
        pushRoutes(routes);

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: buildInstance(),
            with: { customer: 'institution' },
            lines: [{ name: 'Animation', unitPrice: '500', quantity: '1', taxPercent: '20' }]
        });

        const createQuote = calls.find(c => c.url.endsWith('/invoices/') && c.method === 'POST');
        expect(createQuote?.body).not.toHaveProperty('global_discount_wording');
        expect(createQuote?.body).not.toHaveProperty('global_discount_type');
        expect(createQuote?.body).not.toHaveProperty('global_discount_tax_type');
        expect(createQuote?.body).not.toHaveProperty('global_discount_value');
    });

    it('generateQuote : description de ligne -> additional_info, omis si absent', async () => {
        const { manager, calls, routes } = buildManager();
        pushRoutes(routes);

        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance: buildInstance(),
            with: { customer: 'institution' },
            lines: [
                {
                    name: 'Location de la maquette',
                    unitPrice: '500',
                    quantity: '1',
                    taxPercent: '20',
                    description: 'Location de l\'oeuvre "Impulsion", installation comprise'
                },
                { name: 'Option week-end', unitPrice: '200', quantity: '1', taxPercent: '20' }
            ]
        });

        const lineCalls = calls.filter(c => c.url.endsWith('/invoicesimpleitems/'));
        expect(lineCalls[0]?.body).toMatchObject({
            name: 'Location de la maquette',
            additional_info: 'Location de l\'oeuvre "Impulsion", installation comprise'
        });
        expect(lineCalls[1]?.body).not.toHaveProperty('additional_info');
    });
});

describe('IntegrationManager - writeBack à la validation du devis', () => {
    /**
     * Instance à état : updatePropertyValue écrit réellement, comme la
     * vraie Classe qui relit le fichier (l'attach et le writeBack
     * s'enchaînent sur la même propriété).
     */
    const buildStatefulInstance = () => {
        const store: Record<string, any> = {
            institution: '[[Mairie de Grenoble]]',
            financeurs: [
                { financeur: '[[Mairie de Grenoble]]', montant: 500 },
                { financeur: '[[Conseil départemental]]', montant: 200 }
            ],
            partenariats: [
                { partenariat: '[[Partenariat TE38 2026]]' }
            ]
        };
        return {
            store,
            getPropertyValue: jest.fn(async (name: string) => store[name]),
            updatePropertyValue: jest.fn(async (name: string, value: any) => {
                store[name] = value;
            })
        };
    };

    const pushValidateRoutes = (routes: any[]) => {
        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'ACCESS_1' } }) },
            {
                match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/validate/',
                respond: () => ({ status: 200, data: { id: 77, status: 'validated', invoice_number: 'DEV-2026-001' } })
            },
            {
                match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/pdf/',
                respond: () => ({ status: 200, bytes: new Uint8Array([1, 2, 3]) })
            }
        );
    };

    it('écrit les montants (entryMatch + firstEmpty) après validation', async () => {
        const { manager, routes } = buildManager();
        pushValidateRoutes(routes);

        const instance = buildStatefulInstance();
        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 77, subtotal: 560, subtotal_without_global_discount: 1400 },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {},
            writeBack: [
                {
                    property: 'financeurs',
                    entryMatch: 'financeur',
                    amountField: 'montant',
                    amount: '{quote.subtotal}'
                },
                {
                    property: 'partenariats',
                    entryMatch: 'firstEmpty',
                    amountField: 'montant',
                    amount: '{quote.subtotal_without_global_discount - quote.subtotal}'
                }
            ]
        });

        // Financeur matché : montant 560 (HT remisé) + attach PDF/iptId
        expect(instance.store.financeurs[0]).toMatchObject({
            financeur: '[[Mairie de Grenoble]]',
            montant: 560,
            iptId: 77
        });
        expect(instance.store.financeurs[0].devis).toContain('DEV-2026-001');
        // L'autre financeur est intact
        expect(instance.store.financeurs[1]).toEqual({ financeur: '[[Conseil départemental]]', montant: 200 });
        // Partenariat : première entrée sans montant reçoit le co-financement
        expect(instance.store.partenariats[0]).toEqual({
            partenariat: '[[Partenariat TE38 2026]]',
            montant: 840
        });
    });

    it('firstEmpty ne fait rien si aucune entrée n a de montant vide', async () => {
        const { manager, routes } = buildManager();
        pushValidateRoutes(routes);

        const instance = buildStatefulInstance();
        instance.store.partenariats[0].montant = 300;
        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 77, subtotal: 560, subtotal_without_global_discount: 1400 },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {},
            writeBack: [
                { property: 'partenariats', entryMatch: 'firstEmpty', amountField: 'montant', amount: '{quote.subtotal}' }
            ]
        });

        expect(instance.store.partenariats[0].montant).toBe(300);
    });

    it('sans writeBack : comportement inchangé (attach seul)', async () => {
        const { manager, routes } = buildManager();
        pushValidateRoutes(routes);

        const instance = buildStatefulInstance();
        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 77 },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {}
        });

        expect(instance.store.financeurs[0].montant).toBe(500);
        expect(instance.store.partenariats[0]).toEqual({ partenariat: '[[Partenariat TE38 2026]]' });
    });
});

describe('IntegrationManager - client direct (bouton par entrée financeur)', () => {
    it('generateQuote : with.customer peut être un lien direct, sans lecture de propriété', async () => {
        const { manager, calls, routes } = buildManager();

        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/customers/', respond: () => ({ status: 200, data: { count: 1, results: [{ id: 99, name: 'TE38' }] } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoices/', respond: () => ({ status: 201, data: { id: 78, status: 'draft' } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoicesimpleitems/', respond: () => ({ status: 201, data: { id: 1 } }) }
        );

        const instance = buildInstance();
        await manager.executeFlow('IpaidThat', 'generateQuote', {
            instance,
            with: { customer: '[[TE38]]' },
            lines: [{ name: 'Animation', unitPrice: '500', quantity: '1', taxPercent: '20' }]
        });

        // Le lien direct est utilisé comme external_id, sans getPropertyValue('[[TE38]]')
        const matchCall = calls.find(c => c.method === 'GET' && c.url.endsWith('/customers/'));
        expect(matchCall?.query).toMatchObject({ external_id: '[[TE38]]' });
        expect(instance.getPropertyValue).not.toHaveBeenCalledWith('[[TE38]]');

        const createQuote = calls.find(c => c.url.endsWith('/invoices/') && c.method === 'POST');
        expect(createQuote?.body).toMatchObject({ customer: '99' });
    });
});

describe('IntegrationManager - writeBack scalaire (propriété simple de la fiche)', () => {
    const pushValidateRoutes = (routes: any[]) => {
        routes.push(
            { match: c => c.url === 'https://auth.example.com/refresh/', respond: () => ({ status: 200, data: { access: 'A' } }) },
            { match: c => c.method === 'POST' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/validate/', respond: () => ({ status: 200, data: { id: 77, status: 'validated', invoice_number: 'DEV-2026-001' } }) },
            { match: c => c.method === 'GET' && c.url === 'https://api.example.com/inv/api/v5/invoices/77/pdf/', respond: () => ({ status: 200, bytes: new Uint8Array([1]) }) }
        );
    };

    it('une règle avec value écrit une valeur simple (ex: etat = Devis envoyé)', async () => {
        const { manager, routes } = buildManager();
        pushValidateRoutes(routes);

        const instance = {
            getPropertyValue: jest.fn()
                .mockResolvedValueOnce('[[Mairie de Grenoble]]')   // with.customer
                .mockResolvedValueOnce([                           // attach.financeurs
                    { financeur: '[[Mairie de Grenoble]]' }
                ]),
            updatePropertyValue: jest.fn().mockResolvedValue(undefined)
        };

        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 77, invoice_number: 'DEV-2026-001' },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {},
            writeBack: [
                { property: 'etat', value: 'Devis envoyé' }
            ]
        });

        expect(instance.updatePropertyValue).toHaveBeenCalledWith('etat', 'Devis envoyé');
    });

    it('une règle avec value résout aussi les placeholders', async () => {
        const { manager, routes } = buildManager();
        pushValidateRoutes(routes);

        const instance = {
            getPropertyValue: jest.fn()
                .mockResolvedValueOnce('[[Mairie de Grenoble]]')
                .mockResolvedValueOnce([{ financeur: '[[Mairie de Grenoble]]' }]),
            updatePropertyValue: jest.fn().mockResolvedValue(undefined)
        };

        await manager.executeFlow('IpaidThat', 'validateQuote', {
            instance,
            with: { customer: 'institution' },
            quote: { id: 77, invoice_number: 'DEV-2026-001' },
            customer: { id: 42, name: 'Mairie de Grenoble' },
            options: {},
            writeBack: [
                { property: 'reference', value: 'Devis {quote.invoice_number}' }
            ]
        });

        expect(instance.updatePropertyValue).toHaveBeenCalledWith('reference', 'Devis DEV-2026-001');
    });
});
