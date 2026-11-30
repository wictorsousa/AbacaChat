import type { Middleware } from "./middleware-type.ts";
import { config } from "../configs/config.ts";
import { verifyJwt } from "../functions/verify-jwt.ts";
import { Response } from "../response/response.ts";

interface PublicRoute {
    method: string;
    path: string;
}

const PUBLIC_ROUTES: PublicRoute[] = [
    { method: "POST", path: "/authentication/register" },
    { method: "POST", path: "/authentication/login" }
];

const INTERNAL_ROUTE_PATTERN = /^\/[^/]+\/internal(\/|$)/i;

function normalizePath(route: string): string {
    const pathname = new URL(route, "http://localhost").pathname;
    if (pathname.length > 1 && pathname.endsWith("/")) {
        return pathname.slice(0, -1);
    }
    return pathname;
}

function isPublicRoute(method: string, pathname: string): boolean {
    const upperMethod = method.toUpperCase();
    return PUBLIC_ROUTES.some(
        (route) => route.method === upperMethod && route.path === pathname
    );
}

export function authMiddleware(): Middleware {
    return (req, res, context) => {
        delete req.headers["x-user-id"];
        delete req.headers["x-user-handle"];
        delete req.headers["x-user-email"];
        delete req.headers["x-user-nickname"];

        const pathname = normalizePath(context.route);

        if (INTERNAL_ROUTE_PATTERN.test(pathname)) {
            const response = Response.Forbidden(
                "Rotas internas não são acessíveis pelo gateway.",
                context.requestId
            );
            res.setHeader("x-request-id", context.requestId);
            res.writeHead(response.status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response.toPayload()));
            return response;
        }

        if (isPublicRoute(context.method, pathname)) {
            return null;
        }

        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            const response = Response.Unauthorized(
                "Token de autenticação ausente.",
                context.requestId
            );
            res.setHeader("x-request-id", context.requestId);
            res.writeHead(response.status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response.toPayload()));
            return response;
        }

        const token = authHeader.slice(7).trim();
        const claims = verifyJwt(token, config.JWT_SECRET, config.JWT_ISSUER);

        if (!claims) {
            const response = Response.Unauthorized(
                "Token de autenticação inválido ou expirado.",
                context.requestId
            );
            res.setHeader("x-request-id", context.requestId);
            res.writeHead(response.status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response.toPayload()));
            return response;
        }

        req.headers["x-user-id"] = claims.sub;
        if (claims.handle) req.headers["x-user-handle"] = claims.handle;
        if (claims.email) req.headers["x-user-email"] = claims.email;
        if (claims.nickname) req.headers["x-user-nickname"] = claims.nickname;

        return null;
    };
}
