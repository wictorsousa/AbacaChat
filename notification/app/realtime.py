import json
import redis.asyncio as redis
from app.config import settings

class RealtimePublisher:
    def __init__(self):
        self.client = None

    async def connect(self):
        self.client = redis.from_url(settings.redis_url, decode_responses=True)

    async def push_to_user(self, user_id: str, notification_dict: dict):
        if not self.client:
            return
        try:
            await self.client.publish(f"notifications:{user_id}", json.dumps(notification_dict))
        except Exception as e:
            print(f"[Redis Pub/Sub Warning] Falha ao publicar: {e}")

    async def close(self):
        if self.client:
            await self.client.close()

realtime_publisher = RealtimePublisher()