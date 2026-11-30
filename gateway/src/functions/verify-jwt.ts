import crypto from "node:crypto";

export interface JwtClaims {
    sub: string;
    handle?: string;
    email?: string;
    nickname?: string;
    iss?: string;
    exp?: number;
}

export function verifyJwt(token: string, secret: string, expectedIssuer?: string): JwtClaims | null {
    const parts = token.split(".");
    if (parts.length !== 3) {
        return null;
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    if (!encodedHeader || !encodedPayload || !encodedSignature) {
        return null;
    }

    try {
        const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf-8")) as {
            alg?: string;
        };
        if (header.alg !== "HS256") {
            return null;
        }

        const expectedSignature = crypto
            .createHmac("sha256", secret)
            .update(`${encodedHeader}.${encodedPayload}`)
            .digest();
        const providedSignature = Buffer.from(encodedSignature, "base64url");

        if (
            providedSignature.length !== expectedSignature.length ||
            !crypto.timingSafeEqual(providedSignature, expectedSignature)
        ) {
            return null;
        }

        const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf-8")) as JwtClaims;

        if (typeof payload.sub !== "string" || payload.sub.length === 0) {
            return null;
        }

        if (typeof payload.exp !== "number" || Math.floor(Date.now() / 1000) >= payload.exp) {
            return null;
        }

        if (expectedIssuer && payload.iss !== expectedIssuer) {
            return null;
        }

        return payload;
    } catch {
        return null;
    }
}
