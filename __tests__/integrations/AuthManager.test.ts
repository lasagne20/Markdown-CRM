/**
 * AuthManager : schèmes d'authentification déclaratifs des intégrations.
 *
 * - static-key : header résolu depuis un setting (jamais dans le YAML)
 * - jwt-refresh : refresh token -> access token, mis en cache,
 *   invalidable sur 401 (on401: refresh)
 *
 * Les settings sont lus via app.getSetting("integrations.<outil>.<clé>") :
 * la clé est dynamique, quel que soit l'outil.
 */

import { AuthManager } from '../../src/integrations/AuthManager';
import { AuthConfig } from '../../src/integrations/interfaces/config';

describe('AuthManager', () => {
    describe('static-key', () => {
        it('résout le header depuis le setting de l outil', async () => {
            const auth: AuthConfig = {
                type: 'static-key',
                token: 'apiKey',
                header: { 'X-API-Key': '{token}' }
            };
            const getSetting = jest.fn().mockReturnValue('abc123');
            const transport = { request: jest.fn() };

            const manager = new AuthManager(auth, 'Stripe', getSetting as any, transport as any);
            const headers = await manager.getHeaders();

            expect(getSetting).toHaveBeenCalledWith('integrations.Stripe.apiKey');
            expect(headers).toEqual({ 'X-API-Key': 'abc123' });
            expect(transport.request).not.toHaveBeenCalled();
        });

        it('supporte Authorization Bearer avec token statique', async () => {
            const auth: AuthConfig = {
                type: 'static-key',
                token: 'apiKey',
                header: { Authorization: 'Bearer {token}' }
            };
            const getSetting = jest.fn().mockReturnValue('sk_test_42');

            const manager = new AuthManager(auth, 'Other', getSetting as any, {} as any);
            expect(await manager.getHeaders()).toEqual({ Authorization: 'Bearer sk_test_42' });
        });
    });

    describe('jwt-refresh', () => {
        const auth: AuthConfig = {
            type: 'jwt-refresh',
            token: 'refreshToken',
            refresh: {
                method: 'POST',
                url: 'https://app.ipaidthat.io/api/jwt/auth/token/refresh/',
                body: { refresh: '{token}' },
                extract: 'access'
            },
            header: { Authorization: 'Bearer {access}' },
            on401: 'refresh'
        };

        it('obtient un access token et l utilise dans les headers', async () => {
            const getSetting = jest.fn().mockReturnValue('REFRESH_XXX');
            const transport = {
                request: jest.fn().mockResolvedValue({
                    status: 200,
                    data: { access: 'ACCESS_YYY' }
                })
            };

            const manager = new AuthManager(auth, 'IpaidThat', getSetting as any, transport as any);
            const headers = await manager.getHeaders();

            expect(transport.request).toHaveBeenCalledWith(expect.objectContaining({
                method: 'POST',
                url: 'https://app.ipaidthat.io/api/jwt/auth/token/refresh/',
                body: { refresh: 'REFRESH_XXX' }
            }));
            expect(headers).toEqual({ Authorization: 'Bearer ACCESS_YYY' });
        });

        it('cache l access token : un seul refresh pour plusieurs appels', async () => {
            const getSetting = jest.fn().mockReturnValue('REFRESH_XXX');
            const transport = {
                request: jest.fn().mockResolvedValue({
                    status: 200,
                    data: { access: 'ACCESS_YYY' }
                })
            };

            const manager = new AuthManager(auth, 'IpaidThat', getSetting as any, transport as any);
            await manager.getHeaders();
            await manager.getHeaders();

            expect(transport.request).toHaveBeenCalledTimes(1);
        });

        it('invalidate() force un nouveau refresh au prochain appel', async () => {
            const getSetting = jest.fn().mockReturnValue('REFRESH_XXX');
            const transport = {
                request: jest.fn().mockResolvedValue({
                    status: 200,
                    data: { access: 'ACCESS_ZZZ' }
                })
            };

            const manager = new AuthManager(auth, 'IpaidThat', getSetting as any, transport as any);
            await manager.getHeaders();
            manager.invalidate();            // après un 401
            await manager.getHeaders();

            expect(transport.request).toHaveBeenCalledTimes(2);
        });

        it('échoue explicitement si le refresh token n est pas configuré', async () => {
            const getSetting = jest.fn().mockReturnValue(undefined);
            const transport = { request: jest.fn() };

            const manager = new AuthManager(auth, 'IpaidThat', getSetting as any, transport as any);
            await expect(manager.getHeaders()).rejects.toThrow(/refreshToken/);
        });
    });
});
