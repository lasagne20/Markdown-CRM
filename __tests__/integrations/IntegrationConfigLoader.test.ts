/**
 * IntegrationConfigLoader : chargement et validation des configs
 * d'intégration (Outils/Obsidian/Config/Integrations/*.yaml).
 *
 * Chaque outil déclare ses settings (rendus dynamiquement par le plugin),
 * son auth, ses opérations HTTP et son type (capability : invoicing, llm).
 */

import { IntegrationConfigLoader } from '../../src/integrations/IntegrationConfigLoader';

const IPAIDTHAT_YAML = `
name: IpaidThat
type: invoicing
icon: file-pen
enabled: true

settings:
  refreshToken:
    label: Refresh token
    type: secret
    required: true
  senderId:
    label: Billing profile ID
    type: number

auth:
  type: jwt-refresh
  token: refreshToken
  refresh:
    method: POST
    url: https://app.ipaidthat.io/api/jwt/auth/token/refresh/
    body:
      refresh: "{token}"
    extract: access
  header:
    Authorization: "Bearer {access}"
  on401: refresh

http:
  baseUrl: https://app.ipaidthat.io/inv/api/v5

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
        external_id: "{externalId}"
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
      body:
        send_email: "{options.sendEmail}"
        include_quote_validation_link: true
    pdf:
      method: GET
      path: /invoices/{quote.id}/pdf/
      response: binary
  line:
    create:
      method: POST
      path: /invoicesimpleitems/
      body:
        invoice: "{quote.id}"
        name: "{name}"
        unit_price: "{unitPrice}"
`;

describe('IntegrationConfigLoader', () => {
    const buildVault = (yamlContent: (name: string) => string | null) => {
        const app: any = {
            listFiles: jest.fn().mockResolvedValue([
                { path: 'Outils/Obsidian/Config/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' },
                { path: 'Outils/Obsidian/Config/Integrations/Ollama.yaml', basename: 'Ollama', extension: 'yaml' }
            ]),
            readFile: jest.fn().mockImplementation(async (file: any) => yamlContent(file.basename))
        };
        return { app, vault: { app } };
    };

    it('charge la config d un outil depuis le dossier Integrations', async () => {
        const { vault } = buildVault(() => IPAIDTHAT_YAML);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);

        const config = await loader.load('IpaidThat');

        expect(config.name).toBe('IpaidThat');
        expect(config.type).toBe('invoicing');
        expect(config.http?.baseUrl).toBe('https://app.ipaidthat.io/inv/api/v5');
        expect(config.settings?.refreshToken.type).toBe('secret');
        expect(config.settings?.refreshToken.required).toBe(true);
        expect(config.auth?.type).toBe('jwt-refresh');
        expect(config.operations.customer?.match?.pick).toBe('results[0]');
    });

    it('liste les intégrations disponibles', async () => {
        const { vault } = buildVault(() => IPAIDTHAT_YAML);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);

        const names = await loader.listNames();
        expect(names).toContain('IpaidThat');
        expect(names).toContain('Ollama');
    });

    it('retourne null pour un outil inconnu', async () => {
        const { vault } = buildVault(() => null);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);
        expect(await loader.load('Unknown')).toBeNull();
    });

    it('valide qu une config invoicing a toutes les opérations requises', async () => {
        const { vault } = buildVault(() => IPAIDTHAT_YAML);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);
        const config = await loader.load('IpaidThat');

        expect(() => loader.validate(config!)).not.toThrow();
    });

    it('rejette une config invoicing sans quote.pdf', async () => {
        const incomplete = IPAIDTHAT_YAML.replace(
            /    pdf:\n([\s\S]*?)\n  line:/,
            '\n  line:'
        );
        const { vault } = buildVault(() => incomplete);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);
        const config = await loader.load('IpaidThat');

        expect(() => loader.validate(config!)).toThrow(/quote\.pdf/);
    });

    it('rejette une config invoicing sans customer.match', async () => {
        const incomplete = IPAIDTHAT_YAML.replace(/    match:\n([\s\S]*?)    create:/, '    create:');
        const { vault } = buildVault(() => incomplete);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);
        const config = await loader.load('IpaidThat');

        expect(() => loader.validate(config!)).toThrow(/customer\.match/);
    });

    it('rejette une config llm sans operation chat', async () => {
        const llmYaml = `
name: Ollama
type: llm
http:
  baseUrl: http://localhost:11434
operations: {}
`;
        const { vault } = buildVault(() => llmYaml);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);
        const config = await loader.load('Ollama');

        expect(() => loader.validate(config!)).toThrow(/chat/);
    });

    it('valide une config llm avec operation chat', async () => {
        const llmYaml = `
name: Ollama
type: llm
settings:
  model:
    label: Model
    type: text
    default: llama3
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
        const { vault } = buildVault(() => llmYaml);
        const loader = new IntegrationConfigLoader('Outils/Obsidian/Config/Integrations', vault as any);
        const config = await loader.load('Ollama');

        expect(() => loader.validate(config!)).not.toThrow();
    });
});
