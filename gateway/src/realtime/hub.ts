import http from "node:http";
import amqp from "amqplib";
import { createClient } from "redis";
import { logger } from "../loggers/logger.ts";

export interface RealtimeEvent {
    type: string;
    timestamp: string;
    [key: string]: unknown;
}

const EVENTS_EXCHANGE = process.env.RABBITMQ_EXCHANGE_EVENTS || "abacachat.events";
const AUDIT_EXCHANGE = process.env.RABBITMQ_EXCHANGE_AUDIT || "audit.exchange";
const RECONNECT_DELAY_MS = 5000;
const HEARTBEAT_INTERVAL_MS = 20000;

function resolveRabbitMqUrl(): string {
    if (process.env.RABBITMQ_URL) {
        return process.env.RABBITMQ_URL;
    }
    if (process.env.RABBITMQ_HOST) {
        const user = encodeURIComponent(process.env.RABBITMQ_USER || "guest");
        const pass = encodeURIComponent(process.env.RABBITMQ_PASSWORD || "guest");
        const host = process.env.RABBITMQ_HOST;
        const port = process.env.RABBITMQ_PORT || "5672";
        return `amqp://${user}:${pass}@${host}:${port}/`;
    }
    return "amqp://guest:guest@localhost:5672/";
}

function resolveRedisUrl(): string {
    if (process.env.REDIS_URL) {
        return process.env.REDIS_URL;
    }
    if (process.env.REDIS_HOST) {
        const host = process.env.REDIS_HOST;
        const port = process.env.REDIS_PORT || "6379";
        return `redis://${host}:${port}/0`;
    }
    return "redis://localhost:6379/0";
}

function sanitizeEventPayload(raw: Record<string, unknown>, type: string): RealtimeEvent {
    const metadata =
        raw.metadata && typeof raw.metadata === "object"
            ? (raw.metadata as Record<string, unknown>)
            : {};

    const clean: RealtimeEvent = {
        type,
        timestamp: String(raw.timestamp || new Date().toISOString()),
    };

    const directKeys = [
        "action",
        "actorId",
        "authorId",
        "communityId",
        "entityId",
        "entityType",
        "followerId",
        "messageId",
        "noteId",
        "optionId",
        "postId",
        "reaction",
        "roomId",
        "roomName",
        "senderId",
        "targetId",
        "targetType",
        "targetUserId",
        "topicId",
        "userId",
        "voterId",
    ];

    for (const key of directKeys) {
        if (raw[key] !== undefined && raw[key] !== null) {
            clean[key] = raw[key];
        }
    }

    if (!clean.communityId && metadata.communityId) {
        clean.communityId = metadata.communityId;
    }
    if (!clean.postId && metadata.postId) {
        clean.postId = metadata.postId;
    }
    if (!clean.topicId && metadata.topicId) {
        clean.topicId = metadata.topicId;
    }

    return clean;
}

class RealtimeHub {
    private clientsByUser = new Map<string, Set<http.ServerResponse>>();
    private started = false;
    private heartbeatTimer: NodeJS.Timeout | null = null;
    private rabbitConnection: amqp.ChannelModel | null = null;
    private redisSubscriber: ReturnType<typeof createClient> | null = null;

    start(): void {
        if (this.started) return;
        this.started = true;

        this.heartbeatTimer = setInterval(() => {
            this.sendHeartbeat();
        }, HEARTBEAT_INTERVAL_MS);
        this.heartbeatTimer.unref();

        void this.connectRabbitLoop();
        void this.connectRedisLoop();
    }

    handleStreamRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
        const userId = String(req.headers["x-user-id"] || "").trim();
        if (!userId) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Usuário não autenticado." }));
            return;
        }

        req.setTimeout(0);
        res.setTimeout(0);
        req.socket?.setKeepAlive(true);

        res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
        });

        this.addClient(userId, res);
    }

    private addClient(userId: string, res: http.ServerResponse): void {
        let userSockets = this.clientsByUser.get(userId);
        if (!userSockets) {
            userSockets = new Set();
            this.clientsByUser.set(userId, userSockets);
        }
        userSockets.add(res);

        this.writeFrame(res, "connected", {
            type: "CONNECTED",
            userId,
            timestamp: new Date().toISOString(),
        });

        const cleanup = () => {
            const set = this.clientsByUser.get(userId);
            if (!set) return;
            set.delete(res);
            if (set.size === 0) {
                this.clientsByUser.delete(userId);
            }
        };

        res.on("close", cleanup);
        res.on("error", cleanup);
    }

    private writeFrame(res: http.ServerResponse, eventName: string, payload: unknown): void {
        if (res.writableEnded || res.destroyed) return;
        try {
            res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
        } catch {
            // Ignora falha de socket encerrado; listener 'close' limpa a referência
        }
    }

    private sendHeartbeat(): void {
        for (const [userId, sockets] of this.clientsByUser.entries()) {
            for (const res of sockets) {
                if (res.writableEnded || res.destroyed) {
                    sockets.delete(res);
                    continue;
                }
                try {
                    res.write(": keepalive\n\n");
                } catch {
                    sockets.delete(res);
                }
            }
            if (sockets.size === 0) {
                this.clientsByUser.delete(userId);
            }
        }
    }

    broadcast(payload: RealtimeEvent): void {
        for (const sockets of this.clientsByUser.values()) {
            for (const res of sockets) {
                this.writeFrame(res, "domain_event", payload);
            }
        }
    }

    sendToUser(userId: string, payload: RealtimeEvent): void {
        const sockets = this.clientsByUser.get(userId);
        if (!sockets) return;
        for (const res of sockets) {
            this.writeFrame(res, "domain_event", payload);
        }
    }

    private async connectRabbitLoop(): Promise<void> {
        const rabbitUrl = resolveRabbitMqUrl();
        while (this.started) {
            try {
                const conn = await amqp.connect(rabbitUrl);
                this.rabbitConnection = conn;

                conn.on("error", (err) => {
                    logger.warning(`RabbitMQ SSE hub erro: ${err.message}`);
                });

                const closedPromise = new Promise<void>((resolve) => {
                    conn.once("close", () => resolve());
                });

                const channel = await conn.createChannel();
                await channel.assertExchange(EVENTS_EXCHANGE, "topic", { durable: true });
                await channel.assertExchange(AUDIT_EXCHANGE, "topic", { durable: true });

                const { queue } = await channel.assertQueue("", {
                    exclusive: true,
                    autoDelete: true,
                });
                await channel.bindQueue(queue, EVENTS_EXCHANGE, "#");
                await channel.bindQueue(queue, AUDIT_EXCHANGE, "audit.user");

                await channel.consume(
                    queue,
                    (msg) => {
                        if (!msg) return;
                        try {
                            const raw = JSON.parse(msg.content.toString("utf8")) as Record<string, unknown>;
                            const type = String(raw.event || raw.action || "");
                            if (!type) return;

                            const clean = sanitizeEventPayload(raw, type);
                            if (type === "RECOMMENDATION_CREATED" && clean.userId) {
                                this.sendToUser(String(clean.userId), clean);
                            } else {
                                this.broadcast(clean);
                            }
                        } catch {
                            // Ignora mensagens inválidas
                        }
                    },
                    { noAck: true }
                );

                logger.info("Gateway RealtimeHub conectado ao RabbitMQ.");
                await closedPromise;
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                logger.warning(`Gateway RealtimeHub aguardando RabbitMQ: ${msg}`);
            }

            if (this.started) {
                await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
            }
        }
    }

    private async connectRedisLoop(): Promise<void> {
        const redisUrl = resolveRedisUrl();
        while (this.started) {
            try {
                const client = createClient({ url: redisUrl });
                this.redisSubscriber = client;

                client.on("error", (err) => {
                    logger.warning(`Redis SSE hub erro: ${err.message}`);
                });

                const closedPromise = new Promise<void>((resolve) => {
                    client.once("end", () => resolve());
                });

                await client.connect();
                await client.pSubscribe("notifications:*", (rawMessage, channelName) => {
                    try {
                        const userId = channelName.slice("notifications:".length);
                        if (!userId) return;
                        const notification = JSON.parse(rawMessage) as Record<string, unknown>;
                        this.sendToUser(userId, {
                            type: "NOTIFICATION_CREATED",
                            userId,
                            notification,
                            timestamp: String(notification.created_at || new Date().toISOString()),
                        });
                    } catch {
                        // Ignora payload malformado
                    }
                });

                logger.info("Gateway RealtimeHub conectado ao Redis Pub/Sub.");
                await closedPromise;
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                logger.warning(`Gateway RealtimeHub aguardando Redis: ${msg}`);
            }

            if (this.started) {
                await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
            }
        }
    }
}

export const realtimeHub = new RealtimeHub();
