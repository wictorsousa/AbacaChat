import { config } from "../configs/config.ts";
import type { OpenApiSource } from "../interfaces/openapi-source-interface.ts";

type OpenApiObject = Record<string, any>;

const HTTP_METHODS = new Set([
    "get",
    "post",
    "put",
    "delete",
    "patch",
    "head",
    "options",
    "trace"
]);

const COMPONENT_SECTIONS = new Set(["schemas", "securitySchemes"]);
const REF_PREFIXES = ["#/components/schemas/", "#/components/securitySchemes/"];

const sources: OpenApiSource[] = [
    {
        service: "user",
        description: "Serviço de usuários",
        prefix: "/user",
        docsUrl: config.USER_API_DOCS_URL,
        stripPrefix: "/users"
    },
    {
        service: "audit",
        description: "Serviço de auditoria",
        prefix: "/audit",
        docsUrl: config.AUDIT_API_DOCS_URL
    },
    {
        service: "notes",
        description: "Serviço de notas",
        prefix: "/user-notes",
        docsUrl: config.NOTES_API_DOCS_URL,
        requiresUserId: true
    },
    {
        service: "notification",
        description: "Serviço de notificações",
        prefix: "/notification",
        docsUrl: config.NOTIFICATION_API_DOCS_URL,
        requiresUserId: true
    },
    {
        service: "kernel",
        description: "Serviço principal (comunidades, posts, enquetes e mensagens)",
        prefix: "/kernel",
        docsUrl: config.KERNEL_API_DOCS_URL,
        requiresUserId: true
    },
    {
        service: "topics",
        description: "Serviço de tópicos e interesses",
        prefix: "/topics",
        docsUrl: config.TOPICS_API_DOCS_URL,
        requiresUserId: true
    },
    {
        service: "reactions",
        description: "Serviço centralizado de reações",
        prefix: "/reactions",
        docsUrl: config.REACTIONS_API_DOCS_URL,
        requiresUserId: true
    },
    {
        service: "authentication",
        description: "Serviço de autenticação e JWT",
        prefix: "/authentication",
        docsUrl: config.AUTHENTICATION_API_DOCS_URL
    },
    {
        service: "recommendation",
        description: "Serviço de recomendações de usuários e comunidades",
        prefix: "/recommendation",
        docsUrl: config.RECOMMENDATION_API_DOCS_URL,
        requiresUserId: true
    }
];

let cached: { document: OpenApiObject; fetchedAt: number } | null = null;
let pending: Promise<OpenApiObject> | null = null;

function rewriteRefs(value: any, service: string): any {
    if (Array.isArray(value)) {
        return value.map((item) => rewriteRefs(item, service));
    }

    if (value !== null && typeof value === "object") {
        const rewritten: OpenApiObject = {};

        for (const [key, item] of Object.entries(value)) {
            if (key === "$ref" && typeof item === "string") {
                const prefix = REF_PREFIXES.find((candidate) => item.startsWith(candidate));
                if (prefix) {
                    rewritten[key] = `${prefix}${service}_${item.slice(prefix.length)}`;
                    continue;
                }
            }

            rewritten[key] = rewriteRefs(item, service);
        }

        return rewritten;
    }

    return value;
}

function resolvePublicPath(source: OpenApiSource, upstreamPath: string): string {
    const base = source.stripPrefix ?? "";
    let relative = upstreamPath;

    if (base) {
        if (relative === base) {
            relative = "";
        } else if (relative.startsWith(`${base}/`)) {
            relative = relative.slice(base.length);
        }
    }

    if (relative === "" || relative === "/") {
        return source.prefix;
    }

    return `${source.prefix}${relative.startsWith("/") ? "" : "/"}${relative}`;
}

function buildOperationId(service: string, method: string, publicPath: string): string {
    const suffix = `${method}_${publicPath}`
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");

    return `${service}_${suffix}`;
}

function mergeSource(
    target: OpenApiObject,
    source: OpenApiSource,
    document: OpenApiObject
): void {
    target.tags.push({ name: source.service, description: source.description });

    for (const [upstreamPath, pathItem] of Object.entries(document.paths ?? {})) {
        const publicPath = resolvePublicPath(source, upstreamPath);
        const rewrittenItem = rewriteRefs(pathItem, source.service) as OpenApiObject;
        const mergedItem = (target.paths[publicPath] ??= {}) as OpenApiObject;

        for (const [method, operation] of Object.entries(rewrittenItem)) {
            const methodKey = method.toLowerCase();

            if (!HTTP_METHODS.has(methodKey) || operation === null || typeof operation !== "object") {
                mergedItem[method] = operation;
                continue;
            }

            const mergedOperation = operation as OpenApiObject;
            mergedOperation.tags = [source.service];
            mergedOperation.operationId = buildOperationId(source.service, methodKey, publicPath);
            mergedOperation.summary = mergedOperation.summary ?? `${method.toUpperCase()} ${upstreamPath}`;

            if (source.requiresUserId) {
                mergedOperation.security = [{ UserIdHeader: [] }];
            }

            mergedItem[methodKey] = mergedOperation;
        }
    }

    for (const [section, entries] of Object.entries(document.components ?? {})) {
        if (!COMPONENT_SECTIONS.has(section)) {
            continue;
        }

        const targetSection = (target.components[section] ??= {}) as OpenApiObject;

        for (const [name, entry] of Object.entries(entries as OpenApiObject)) {
            targetSection[`${source.service}_${name}`] = rewriteRefs(entry, source.service);
        }
    }
}

async function fetchDocument(url: string): Promise<OpenApiObject> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
        const response = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: "application/json" }
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }

        return (await response.json()) as OpenApiObject;
    } finally {
        clearTimeout(timeout);
    }
}

async function buildDocument(): Promise<OpenApiObject> {
    const failures: string[] = [];

    const document: OpenApiObject = {
        openapi: "3.1.0",
        info: {
            title: "AbacaChat Gateway API",
            version: "1.0.0",
            description: "Documentação agregada das rotas expostas pelo gateway."
        },
        servers: [{ url: "/", description: "AbacaChat Gateway" }],
        tags: [],
        paths: {},
        components: {
            schemas: {},
            securitySchemes: {
                UserIdHeader: {
                    type: "apiKey",
                    in: "header",
                    name: "X-User-Id",
                    description: "Identificador do usuário exigido pelos serviços de notas e notificações."
                }
            }
        }
    };

    await Promise.all(sources.map(async (source) => {
        try {
            mergeSource(document, source, await fetchDocument(source.docsUrl));
        } catch (error) {
            failures.push(`${source.service}: ${(error as Error).message}`);
        }
    }));

    if (failures.length > 0) {
        document.info.description += ` Falhas ao carregar documentos: ${failures.join("; ")}.`;
    }

    document.tags.sort((left: OpenApiObject, right: OpenApiObject) => left.name.localeCompare(right.name));
    document.paths = Object.fromEntries(
        Object.entries(document.paths).sort(([left], [right]) => left.localeCompare(right))
    );

    return document;
}

export async function getAggregatedOpenApi(): Promise<OpenApiObject> {
    const now = Date.now();

    if (cached && now - cached.fetchedAt < config.OPENAPI_CACHE_TTL_MS) {
        return cached.document;
    }

    if (!pending) {
        pending = buildDocument()
            .then((document) => {
                cached = { document, fetchedAt: Date.now() };
                return document;
            })
            .finally(() => {
                pending = null;
            });
    }

    return pending;
}
