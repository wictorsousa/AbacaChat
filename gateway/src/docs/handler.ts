import { readFile } from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

import { getAggregatedOpenApi } from "../openapi/aggregator.ts";

const DOC_PATHS = new Set([
    "/docs",
    "/swagger",
    "/swagger-ui.html",
    "/swagger-ui",
    "/swagger-ui/"
]);

const ASSETS = new Set([
    "swagger-ui.css",
    "swagger-ui-bundle.js",
    "swagger-ui-standalone-preset.js",
    "favicon-32x32.png"
]);

const CONTENT_TYPES: Record<string, string> = {
    "swagger-ui.css": "text/css; charset=utf-8",
    "swagger-ui-bundle.js": "application/javascript; charset=utf-8",
    "swagger-ui-standalone-preset.js": "application/javascript; charset=utf-8",
    "favicon-32x32.png": "image/png"
};

const SWAGGER_DIRS = [
    process.env.SWAGGER_UI_DIR,
    path.resolve(process.cwd(), "public/swagger-ui"),
    path.resolve(process.cwd(), "node_modules/swagger-ui-dist")
].filter((directory): directory is string => Boolean(directory));

const DOC_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>AbacaChat Gateway API</title>
    <link rel="stylesheet" href="/swagger-ui/swagger-ui.css" />
</head>
<body>
    <div id="swagger-ui"></div>
    <script src="/swagger-ui/swagger-ui-bundle.js"></script>
    <script src="/swagger-ui/swagger-ui-standalone-preset.js"></script>
    <script>
        window.onload = () => {
            window.ui = SwaggerUIBundle({
                url: "/openapi.json",
                dom_id: "#swagger-ui",
                deepLinking: true,
                presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
                plugins: [SwaggerUIBundle.plugins.DownloadUrl],
                layout: "StandaloneLayout"
            });
        };
    </script>
</body>
</html>`;

function send(
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    contentType: string,
    body: string | Buffer
): void {
    res.writeHead(status, {
        "Content-Type": contentType,
        "Cache-Control": "no-store"
    });
    res.end(req.method === "HEAD" ? undefined : body);
}

async function readAsset(fileName: string): Promise<Buffer> {
    for (const directory of SWAGGER_DIRS) {
        try {
            return await readFile(path.join(directory, fileName));
        } catch {
            continue;
        }
    }

    throw new Error(`Asset não encontrado: ${fileName}`);
}

export async function handleDocsRequest(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string
): Promise<boolean> {
    if (req.method !== "GET" && req.method !== "HEAD") {
        return false;
    }

    if (pathname === "/openapi.json") {
        try {
            const document = await getAggregatedOpenApi();
            send(req, res, 200, "application/json; charset=utf-8", JSON.stringify(document));
        } catch (error) {
            send(
                req,
                res,
                500,
                "application/json; charset=utf-8",
                JSON.stringify({ error: (error as Error).message })
            );
        }

        return true;
    }

    if (DOC_PATHS.has(pathname)) {
        send(req, res, 200, "text/html; charset=utf-8", DOC_HTML);
        return true;
    }

    if (pathname.startsWith("/swagger-ui/")) {
        const fileName = pathname.slice("/swagger-ui/".length);

        if (!ASSETS.has(fileName)) {
            send(req, res, 404, "text/plain; charset=utf-8", "Not Found");
            return true;
        }

        try {
            const body = await readAsset(fileName);
            send(req, res, 200, CONTENT_TYPES[fileName] ?? "application/octet-stream", body);
        } catch {
            send(req, res, 404, "text/plain; charset=utf-8", "Not Found");
        }

        return true;
    }

    return false;
}
