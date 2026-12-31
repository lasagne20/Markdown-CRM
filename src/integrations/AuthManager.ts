/**
 * AuthManager : schèmes d'authentification déclaratifs des intégrations.
 *
 * - static-key : header(s) résolu(s) depuis un setting du plugin
 *   (integrations.<outil>.<clé>) — jamais dans le YAML du vault
 * - jwt-refresh : refresh token -> access token (mis en cache),
 *   invalidable après un 401 pour forcer un nouveau refresh
 */

import { AuthConfig } from './interfaces/config';
import { HttpTransport } from './interfaces/http';
import { PlaceholderResolver, pickPath } from './PlaceholderResolver';

export class AuthManager {
    private accessToken: string | null = null;

    constructor(
        private config: AuthConfig,
        private toolName: string,
        private getSetting: (key: string) => any,
        private transport: HttpTransport
    ) {}

    private settingKey(name?: string): string {
        return `integrations.${this.toolName}.${name}`;
    }

    /**
     * Headers d'authentification pour un appel API.
     */
    async getHeaders(): Promise<Record<string, string>> {
        if (!this.config || this.config.type === 'static-key') {
            return this.resolveHeaderTemplate(this.config?.header || {});
        }

        // jwt-refresh
        if (!this.accessToken) {
            await this.refresh();
        }
        return this.resolveHeaderTemplate(
            this.config.header || { Authorization: 'Bearer {access}' },
            { access: this.accessToken }
        );
    }

    private resolveHeaderTemplate(
        header: Record<string, string>,
        extra: Record<string, any> = {}
    ): Record<string, string> {
        const token = this.config?.token
            ? this.getSetting(this.settingKey(this.config.token))
            : undefined;
        const resolver = new PlaceholderResolver({ token, ...extra });
        return resolver.resolveObject(header);
    }

    /**
     * Appelle l'endpoint de refresh et met l'access token en cache.
     */
    private async refresh(): Promise<void> {
        const token = this.config.token ? this.getSetting(this.settingKey(this.config.token)) : undefined;
        if (!token) {
            throw new Error(
                `Integration ${this.toolName}: missing setting ${this.settingKey(this.config.token)}` +
                ` (refresh token not configured in plugin settings)`
            );
        }

        const spec = this.config.refresh;
        if (!spec) {
            throw new Error(`Integration ${this.toolName}: jwt-refresh requires auth.refresh`);
        }

        const resolver = new PlaceholderResolver({ token });
        const response = await this.transport.request({
            method: spec.method,
            url: spec.url,
            headers: { 'Content-Type': 'application/json', ...(spec.headers || {}) },
            body: spec.body ? resolver.resolveObject(spec.body) : undefined
        });

        if (response.status >= 400) {
            throw new Error(`Integration ${this.toolName}: auth refresh failed (${response.status})`);
        }

        this.accessToken = spec.extract ? pickPath(response.data, spec.extract) : response.data;
        if (!this.accessToken) {
            throw new Error(`Integration ${this.toolName}: auth refresh returned no access token`);
        }
    }

    /**
     * Après un 401 : le prochain getHeaders() forcera un nouveau refresh.
     */
    invalidate(): void {
        this.accessToken = null;
    }
}
