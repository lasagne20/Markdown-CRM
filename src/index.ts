// Core exports
export * from './interfaces';
export * from './properties';
export * from './vault';

export { EmailThreadParser, parseEmailDate } from './utils/Email/EmailThreadParser';
export type { ParsedEmail } from './utils/Email/EmailThreadParser';
export { EmailIngestionService } from './utils/Email/EmailIngestion';
export type { IngestOptions, IngestResult } from './utils/Email/EmailIngestion';
export { DashboardRenderer } from './display/DashboardRenderer';

// Configurable integrations (invoicing, llm, custom)
export * from './integrations/interfaces';
export { PlaceholderResolver, pickPath } from './integrations/PlaceholderResolver';
export { AuthManager } from './integrations/AuthManager';
export { IntegrationConfigLoader } from './integrations/IntegrationConfigLoader';
export { IntegrationManager, resolveCustomerData } from './integrations/IntegrationManager';
