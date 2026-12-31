/**
 * Barrel public des types d'intégration — l'API exposée par
 * src/index.ts est inchangée. L'organisation par domaine :
 *
 * - http.ts    : contrat du transport HTTP injecté (plugin → requestUrl)
 * - auth.ts    : déclaration d'authentification (logique : AuthManager)
 * - config.ts  : YAML d'une intégration (settings, opérations, résultat)
 *                (chargement : IntegrationConfigLoader)
 * - flows.ts   : paramètres des flows et règles write-back
 *                (orchestration : IntegrationManager / ProcessManager)
 */

export * from './http';
export * from './auth';
export * from './config';
export * from './flows';
