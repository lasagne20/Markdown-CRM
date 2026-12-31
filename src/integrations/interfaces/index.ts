/**
 * Barrel des types d'intégration — l'API exposée par src/index.ts est
 * inchangée. Trois préoccupations distinctes :
 *
 * - http.ts   : contrat du transport HTTP injecté (plugin → requestUrl)
 * - config.ts : déclaration YAML d'une intégration (settings, auth,
 *               opérations, résultat) — loader : IntegrationConfigLoader,
 *               logique auth : AuthManager
 * - flows.ts  : paramètres des flows et règles write-back
 *               (orchestration : IntegrationManager / ProcessManager)
 */

export * from './http';
export * from './config';
export * from './flows';
