export interface OpenApiSource {
    service: string;
    description: string;
    prefix: string;
    docsUrl: string;
    stripPrefix?: string;
    requiresUserId?: boolean;
}
