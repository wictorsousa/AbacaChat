import dotenv from "dotenv";
import { Config } from "../interfaces/config-interface.ts";

dotenv.config();

export const config: Config = {
    GATEWAY_PORT: parseInt(process.env.GATEWAY_PORT as string) || 3030,
    KERNEL_MODULE_URL: process.env.KERNEL_MODULE_URL as string || "http://localhost:3031",
    USER_MODULE_URL: process.env.USER_MODULE_URL as string || "http://localhost:3032/users",
    AUDIT_MODULE_URL: process.env.AUDIT_MODULE_URL as string || "http://localhost:3037",
    RECOMANDATION_MODULE_URL: process.env.RECOMANDATION_MODULE_URL as string || "http://localhost:3033",
    NOTIFICATION_MODULE_URL: process.env.NOTIFICATION_MODULE_URL as string || "http://localhost:3034",
    AUTHENTICATION_MODULE_URL: process.env.AUTHENTICATION_MODULE_URL as string || "http://localhost:3035",
    USER_NOTES_MODULE_URL: process.env.USER_NOTES_MODULE_URL as string || "http://localhost:3036",
    TOPICS_MODULE_URL: process.env.TOPICS_MODULE_URL as string || "http://localhost:8086",
    REACTIONS_MODULE_URL: process.env.REACTIONS_MODULE_URL as string || "http://localhost:8087",
    KERNEL_API_DOCS_URL: process.env.KERNEL_API_DOCS_URL as string || "http://localhost:8000/openapi.json",
    USER_API_DOCS_URL: process.env.USER_API_DOCS_URL as string || "http://localhost:3032/v3/api-docs",
    AUDIT_API_DOCS_URL: process.env.AUDIT_API_DOCS_URL as string || "http://localhost:3037/v3/api-docs",
    NOTES_API_DOCS_URL: process.env.NOTES_API_DOCS_URL as string || "http://localhost:3036/openapi.json",
    NOTIFICATION_API_DOCS_URL: process.env.NOTIFICATION_API_DOCS_URL as string || "http://localhost:3034/openapi.json",
    TOPICS_API_DOCS_URL: process.env.TOPICS_API_DOCS_URL as string || "http://localhost:8086/openapi.json",
    REACTIONS_API_DOCS_URL: process.env.REACTIONS_API_DOCS_URL as string || "http://localhost:8087/openapi.json",
    AUTHENTICATION_API_DOCS_URL: process.env.AUTHENTICATION_API_DOCS_URL as string || "http://localhost:3035/v3/api-docs",
    RECOMMENDATION_API_DOCS_URL: process.env.RECOMMENDATION_API_DOCS_URL as string || "http://localhost:3033/openapi.json",
    OPENAPI_CACHE_TTL_MS: parseInt(process.env.OPENAPI_CACHE_TTL_MS as string) || 60000,
    JWT_SECRET: process.env.JWT_SECRET as string || "dev-jwt-secret-change-in-production-32bytes!",
    JWT_ISSUER: process.env.JWT_ISSUER as string || "abacachat-auth"
};
