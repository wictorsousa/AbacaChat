export interface Config {
    GATEWAY_PORT: number;
    KERNEL_MODULE_URL: string;
    USER_MODULE_URL: string;
    AUDIT_MODULE_URL: string;
    RECOMANDATION_MODULE_URL: string;
    NOTIFICATION_MODULE_URL: string;
    AUTHENTICATION_MODULE_URL: string;
    USER_NOTES_MODULE_URL: string;
    TOPICS_MODULE_URL: string;
    REACTIONS_MODULE_URL: string;
    KERNEL_API_DOCS_URL: string;
    USER_API_DOCS_URL: string;
    AUDIT_API_DOCS_URL: string;
    NOTES_API_DOCS_URL: string;
    NOTIFICATION_API_DOCS_URL: string;
    TOPICS_API_DOCS_URL: string;
    REACTIONS_API_DOCS_URL: string;
    AUTHENTICATION_API_DOCS_URL: string;
    RECOMMENDATION_API_DOCS_URL: string;
    OPENAPI_CACHE_TTL_MS: number;
    JWT_SECRET: string;
    JWT_ISSUER: string;
}