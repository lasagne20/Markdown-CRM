/**
 * IntegrationManager : orchestration des flows par capability.
 *
 * - invoicing : generateQuote (find-or-create client, devis draft, lignes),
 *   validateQuote (validation, PDF, attachement dans la fiche)
 * - llm : chat (POST, extraction du texte)
 *
 * Le transport HTTP est injecté (requestUrl côté plugin) ; les settings
 * sont lus via app.getSetting("integrations.<outil>.<clé>"). Les configs
 * sont chargées par IntegrationConfigLoader depuis le vault.
 */

import { AuthManager } from './AuthManager';
import { IntegrationConfigLoader } from './IntegrationConfigLoader';
import { PlaceholderResolver, pickPath } from './PlaceholderResolver';
import {
    EndpointSpec,
    IntegrationConfig
} from './interfaces/config';
import { FlowParams } from './interfaces/flows';
import { HttpTransport, HttpResponse } from './interfaces/http';

interface CallResult {
    value: any;
    raw: HttpResponse;
}

/** Nettoie un wikilink "[[Chemin/Fiche.md|Alias]]" en nom affichable */
function cleanLinkName(link: string): string {
    if (!link) { return ''; }
    const match = String(link).match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
    if (match) {
        if (match[2]) { return match[2].trim(); }
        return match[1].trim().split('/').pop()!.replace(/\.md$/, '');
    }
    return String(link);
}

/** Chemin de fichier d'un wikilink ("[[a/b|X]]" -> "a/b.md") */
function linkToPath(link: string): string {
    const match = String(link).match(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/);
    const raw = match ? match[1].trim() : String(link).trim();
    return /\.[a-zA-Z0-9]+$/.test(raw) ? raw : `${raw}.md`;
}

/** Lit une clé de métadonnées en essayant les alias de casse */
function metadataValue(metadata: Record<string, any>, keys: string[]): any {
    for (const key of keys) {
        if (metadata[key] !== undefined && metadata[key] !== null && metadata[key] !== '') {
            return metadata[key];
        }
    }
    return '';
}

/**
 * Résout les données client depuis la note liée (ex: fiche
 * Institution) : name, email, siret, address, zip, city.
 * Retourne null si la note est introuvable.
 */
export async function resolveCustomerData(
    app: any,
    link: string
): Promise<Record<string, any> | null> {
    if (!app?.getFile || !app?.getMetadata || !link) {
        return null;
    }

    const path = linkToPath(link);
    const file = await app.getFile(path);
    if (!file) {
        return null;
    }

    const metadata = await app.getMetadata(file);

    return {
        name: cleanLinkName(link),
        email: metadataValue(metadata, ['email', 'Email']),
        siret: metadataValue(metadata, ['siret', 'Siret', 'SIRET']),
        address: metadataValue(metadata, ['adresse', 'Adresse', 'address']),
        zip: metadataValue(metadata, ['codePostal', 'CodePostal', 'Code postal']),
        city: metadataValue(metadata, ['ville', 'Ville', 'commune']),
        path
    };
}

export class IntegrationManager {
    private configs = new Map<string, IntegrationConfig>();
    private authManagers = new Map<string, AuthManager>();

    constructor(
        private app: any,
        private loader: IntegrationConfigLoader,
        private transport: HttpTransport
    ) {}

    /**
     * Config d'un outil : chargée, validée, en cache.
     */
    async getConfig(toolName: string): Promise<IntegrationConfig> {
        if (this.configs.has(toolName)) {
            return this.configs.get(toolName)!;
        }

        const config = await this.loader.load(toolName);
        if (!config) {
            throw new Error(`Integration not found: ${toolName}`);
        }

        this.loader.validate(config);

        if (config.enabled === false) {
            throw new Error(`Integration ${toolName} is disabled`);
        }

        this.configs.set(toolName, config);
        return config;
    }

    /**
     * Exécute un flow d'une intégration (depuis IntegrationAction ou le plugin).
     */
    async executeFlow(toolName: string, flow: string, params: FlowParams): Promise<any> {
        const config = await this.getConfig(toolName);

        switch (flow) {
            case 'generateQuote':
                return this.generateQuote(config, params);
            case 'previewQuote':
                return this.previewQuote(config, params);
            case 'deleteQuote':
                return this.deleteQuote(config, params);
            case 'validateQuote':
                return this.validateQuote(config, params);
            case 'listSenders':
                return this.listSenders(config, params);
            case 'lookupCompany':
                return this.lookupCompany(config, params);
            case 'chat':
                return this.chat(config, params);
            default:
                throw new Error(`Integration ${toolName}: unknown flow "${flow}"`);
        }
    }

    // ------------------------------------------------------------------
    // Appel HTTP d'une opération
    // ------------------------------------------------------------------

    private getAuthManager(config: IntegrationConfig): AuthManager {
        const cacheKey = config.name;
        if (!this.authManagers.has(cacheKey)) {
            this.authManagers.set(cacheKey, new AuthManager(
                config.auth || { type: 'static-key' },
                config.name,
                (key: string) => this.app.getSetting(key),
                this.transport
            ));
        }
        return this.authManagers.get(cacheKey)!;
    }

    /**
     * Lit les settings déclarés de l'outil : valeurs du plugin, sinon défauts.
     */
    private readSettings(config: IntegrationConfig): Record<string, any> {
        const values: Record<string, any> = {};
        for (const [key, decl] of Object.entries(config.settings || {})) {
            const value = this.app.getSetting(`integrations.${config.name}.${key}`);
            if (value !== undefined) {
                values[key] = value;
            } else if (decl.default !== undefined) {
                values[key] = decl.default;
            }
        }
        return values;
    }

    private async callOnce(
        config: IntegrationConfig,
        spec: EndpointSpec,
        context: Record<string, any>
    ): Promise<CallResult> {
        const auth = this.getAuthManager(config);
        const resolver = new PlaceholderResolver(context);

        const baseUrl = config.http?.baseUrl || '';
        const url = baseUrl + resolver.resolveString(spec.path);

        const query: Record<string, any> = {};
        for (const [key, value] of Object.entries(spec.query || {})) {
            const resolved = typeof value === 'string' ? resolver.resolveString(value) : value;
            if (resolved !== undefined && resolved !== null && resolved !== '') {
                query[key] = resolved;
            }
        }

        const hasBody = spec.body !== undefined;
        const headers: Record<string, string> = {
            ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
            ...(config.http?.headers || {}),
            ...(spec.headers || {})
        };
        const authHeaders = await auth.getHeaders();
        Object.assign(headers, authHeaders);

        // Champs résolvant en chaîne vide -> omis (les APIs attendent
        // l'absence du champ plutôt que "" pour les champs optionnels/
        // nullables ; ex: sender non configuré, email absent)
        const resolvedBody: any = hasBody ? resolver.resolveObject(spec.body) : undefined;
        if (resolvedBody && typeof resolvedBody === 'object' && !Array.isArray(resolvedBody)) {
            for (const key of Object.keys(resolvedBody)) {
                if (resolvedBody[key] === '') {
                    delete resolvedBody[key];
                }
            }
        }

        const raw = await this.transport.request({
            method: spec.method,
            url,
            headers,
            query: Object.keys(query).length > 0 ? query : undefined,
            body: hasBody ? resolvedBody : undefined
        });

        return { value: this.extractValue(spec, raw), raw };
    }

    /**
     * Appelle une opération, avec re-tentative une fois après un 401
     * quand auth.on401 === "refresh".
     */
    private async call(
        config: IntegrationConfig,
        spec: EndpointSpec,
        context: Record<string, any>
    ): Promise<CallResult> {
        let result = await this.callOnce(config, spec, context);

        if (result.raw.status === 401 &&
            config.auth?.on401 === 'refresh') {
            this.getAuthManager(config).invalidate();
            result = await this.callOnce(config, spec, context);
        }

        if (result.raw.status >= 400) {
            // Détail de la réponse API inclus dans l'erreur : sans lui,
            // un 400 (champ invalide, champ manquant) est indéboguable
            let detail = '';
            const data = result.raw.data;
            if (data) {
                try {
                    detail = ' — ' + (typeof data === 'string'
                        ? data.slice(0, 500)
                        : JSON.stringify(data).slice(0, 500));
                } catch {
                    detail = '';
                }
            }
            throw new Error(
                `Integration ${config.name}: HTTP ${result.raw.status} on ${spec.method} ${spec.path}${detail}`
            );
        }

        return result;
    }

    private extractValue(spec: EndpointSpec, raw: HttpResponse): any {
        if (spec.response === 'binary') {
            return raw.bytes;
        }
        let value: any = raw.data;
        if (spec.pick) {
            value = pickPath(raw.data, spec.pick);
        } else if (spec.extract) {
            value = pickPath(raw.data, spec.extract);
        }

        // Normalisation : chaque élément du tableau pické devient un
        // objet résolu avec les placeholders {item.*}
        if (spec.map && Array.isArray(value)) {
            return value.map(item => {
                const resolver = new PlaceholderResolver({ item });
                return resolver.resolveObject(spec.map!);
            });
        }

        return value;
    }

    // ------------------------------------------------------------------
    // Contexte commun (fiche courante + settings)
    // ------------------------------------------------------------------

    /**
     * Contexte de base : settings de l'outil + propriétés référencées
     * dans les valeurs `with` (ex: prompt "{nom}" -> propriété nom de la
     * fiche).
     */
    private async buildContext(
        config: IntegrationConfig,
        params: FlowParams
    ): Promise<Record<string, any>> {
        const context: Record<string, any> = {
            settings: this.readSettings(config),
            options: params.options || {}
        };

        if (params.instance && params.with) {
            for (const value of Object.values(params.with)) {
                if (typeof value !== 'string') { continue; }
                const placeholders = value.match(/\{([^{}]+)\}/g) || [];
                for (const placeholder of placeholders) {
                    const propName = placeholder.slice(1, -1).trim().split('.')[0];
                    if (!context[propName] && params.instance.getPropertyValue) {
                        context[propName] = await params.instance.getPropertyValue(propName);
                    }
                }
            }
        }

        return context;
    }

    // ------------------------------------------------------------------
    // Flow invoicing : generateQuote
    // ------------------------------------------------------------------

    /** Une donnée de localisation/SIRET est-elle présente (justifie un PATCH) ? */
    private hasLocationData(customerData: Record<string, any>): boolean {
        return Boolean(
            customerData.siret || customerData.address || customerData.zip || customerData.city
        );
    }

    private async generateQuote(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const customerSpec = config.operations.customer!;
        const quoteSpec = config.operations.quote!;
        const lineSpec = config.operations.line!;

        // Client : propriété de la fiche désignée par with.customer, ou
        // lien direct (bouton par entrée : "{entry.financeur}" déjà résolu)
        const customerProperty = params.with?.customer;
        const customerLink = params.customerLink ??
            (customerProperty
                ? (typeof customerProperty === 'string' && customerProperty.includes('[[')
                    ? customerProperty
                    : params.instance?.getPropertyValue
                        ? await params.instance.getPropertyValue(customerProperty)
                        : undefined)
                : undefined);
        if (!customerLink) {
            throw new Error(
                `Integration ${config.name}: generateQuote requires with.customer or customerLink`
            );
        }

        // Données client enrichies (siret, adresse) : explicites depuis le
        // modal, sinon résolues depuis la note Institution liée
        const customerData = params.customerData ??
            (await resolveCustomerData(this.app, customerLink)) ?? {};

        const context: Record<string, any> = {
            ...(await this.buildContext(config, params)),
            externalId: customerLink,
            institution: {
                name: cleanLinkName(customerLink),
                link: customerLink,
                email: customerData.email || ''
            },
            customerData
        };

        // Find-or-create du client (external_id déterministe) ; un client
        // existant est mis à jour (PATCH) s'il manque des données de localisation
        let customer = (await this.call(config, customerSpec.match!, context)).value;
        if (customer) {
            if (customerSpec.update && this.hasLocationData(customerData)) {
                await this.call(config, customerSpec.update!, { ...context, customer });
            }
        } else {
            customer = (await this.call(config, customerSpec.create!, context)).value;
        }

        // Devis en draft (ajustable, non numéroté) ; la remise globale
        // du template (params.discount) alimente les placeholders
        const quote = (await this.call(config, quoteSpec.create!, {
            ...context,
            customer,
            ...(params.discount ? { discount: params.discount } : {})
        })).value;

        // Lignes
        for (const line of params.lines || []) {
            await this.call(config, lineSpec.create!, {
                ...context,
                customer,
                quote,
                ...line
            });
        }

        return { quote, customer };
    }

    // ------------------------------------------------------------------
    // Flow invoicing : previewQuote (aperçu HTML du draft pour le modal)
    // ------------------------------------------------------------------

    private async previewQuote(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const previewSpec = config.operations.quote?.preview;
        if (!previewSpec) {
            throw new Error(
                `Integration ${config.name}: previewQuote requires quote.preview operation`
            );
        }

        const context = {
            ...(await this.buildContext(config, params)),
            quote: params.quote
        };

        return (await this.call(config, previewSpec, context)).value;
    }

    // ------------------------------------------------------------------
    // Flow invoicing : deleteQuote (suppression du draft, retour édition)
    // ------------------------------------------------------------------

    private async deleteQuote(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const deleteSpec = config.operations.quote?.delete;
        if (!deleteSpec) {
            throw new Error(
                `Integration ${config.name}: deleteQuote requires quote.delete operation`
            );
        }

        const context = {
            ...(await this.buildContext(config, params)),
            quote: params.quote
        };

        await this.call(config, deleteSpec, context);
        return true;
    }

    // ------------------------------------------------------------------
    // Flow invoicing : listSenders (profils de facturation, settings UI)
    // ------------------------------------------------------------------

    private async listSenders(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const listSpec = config.operations.sender?.list;
        if (!listSpec) {
            throw new Error(
                `Integration ${config.name}: listSenders requires sender.list operation`
            );
        }

        const context = await this.buildContext(config, params);
        return (await this.call(config, listSpec, context)).value;
    }

    // ------------------------------------------------------------------
    // Flow lookupCompany (recherche SIRET, ex: API Recherche d'entreprises)
    // ------------------------------------------------------------------

    private async lookupCompany(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const searchSpec = config.operations.company?.search;
        if (!searchSpec) {
            throw new Error(
                `Integration ${config.name}: lookupCompany requires company.search operation`
            );
        }

        const context = {
            ...(await this.buildContext(config, params)),
            query: params.query
        };

        return (await this.call(config, searchSpec, context)).value;
    }

    // ------------------------------------------------------------------
    // Flow invoicing : validateQuote (validation + PDF + attachement)
    // ------------------------------------------------------------------

    private async validateQuote(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const quoteSpec = config.operations.quote!;

        const context: Record<string, any> = {
            ...(await this.buildContext(config, params)),
            quote: params.quote,
            customer: params.customer
        };

        const validated = (await this.call(config, quoteSpec.validate!, context)).value;
        const quote = { ...(params.quote || {}), ...(validated || {}) };

        const pdfBytes = (await this.call(config, quoteSpec.pdf!, { ...context, quote })).value;

        // Résolution du chemin du PDF
        const resultConfig = config.result || {};
        const resolver = new PlaceholderResolver({
            quote,
            customer: params.customer,
            settings: context.settings,
            options: context.options
        });
        const pdfFolder = resolver.resolveString(resultConfig.pdfFolder || 'Facturation');
        const pdfName = resolver.resolveString(resultConfig.pdfName || 'Quote-{quote.id}.pdf');
        const pdfPath = `${pdfFolder}/${pdfName}`;

        await this.app.createFile(pdfPath, pdfBytes);

        // Attachement dans la fiche (ex: financeurs[].devis + iptId) et
        // écriture des montants (writeBack du process) partagent la
        // même valeur de comparaison : le lien client
        const attach = resultConfig.attach;
        const writeBackRules = params.writeBack;
        if ((attach || writeBackRules) && params.instance?.getPropertyValue) {
            const customerProperty = params.with?.customer;
            const matchValue = params.customerLink ??
                (customerProperty
                    ? await params.instance.getPropertyValue(customerProperty)
                    : undefined);

            if (attach) {
                const current = await params.instance.getPropertyValue(attach.property);
                const entries = Array.isArray(current)
                    ? current.map((entry: any) => ({ ...entry }))
                    : [];

                let entry = attach.entryMatch
                    ? entries.find((e: any) => e[attach.entryMatch!] === matchValue)
                    : undefined;
                if (!entry) {
                    entry = attach.entryMatch ? { [attach.entryMatch]: matchValue } : {};
                    entries.push(entry);
                }

                entry[attach.field] = pdfPath;
                if (attach.idField && quote.id !== undefined) {
                    entry[attach.idField] = quote.id;
                }

                await params.instance.updatePropertyValue(attach.property, entries);
            }

            // Montants calculés par l'outil -> entrées de la fiche
            // (ex: financeurs[].montant = HT remisé, partenariats[].montant
            // = co-financement) ou valeurs simples (ex: etat). Uniquement
            // à la validation : données définitives.
            for (const rule of writeBackRules || []) {
                const amountResolver = new PlaceholderResolver({
                    quote,
                    customer: params.customer,
                    options: context.options
                });

                // Variante scalaire : propriété simple (ex: etat)
                if ('value' in rule) {
                    const resolvedValue = amountResolver.resolveString(rule.value);
                    if (resolvedValue !== '') {
                        await params.instance.updatePropertyValue(rule.property, resolvedValue);
                    }
                    continue;
                }

                const current = await params.instance.getPropertyValue(rule.property);
                if (!Array.isArray(current)) { continue; }
                const entries = current.map((entry: any) => ({ ...entry }));

                const isEmptyAmount = (v: any) =>
                    v === undefined || v === null || v === '';
                const entry = rule.entryMatch === 'firstEmpty'
                    ? entries.find((e: any) => isEmptyAmount(e[rule.amountField]))
                    : rule.entryMatch
                        ? entries.find((e: any) => e[rule.entryMatch!] === matchValue)
                        : entries[0];
                if (!entry) { continue; }

                const amount = Number(amountResolver.resolveString(rule.amount));
                if (Number.isFinite(amount)) {
                    entry[rule.amountField] = amount;
                    await params.instance.updatePropertyValue(rule.property, entries);
                }
            }
        }

        return { quote, pdfPath };
    }

    // ------------------------------------------------------------------
    // Flow llm : chat
    // ------------------------------------------------------------------

    private async chat(config: IntegrationConfig, params: FlowParams): Promise<any> {
        const chatSpec = config.operations.chat!;

        const context: Record<string, any> = {
            ...(await this.buildContext(config, params)),
            prompt: params.prompt,
            ...params.with
        };

        const result = await this.call(config, chatSpec, context);
        return result.value;
    }
}
