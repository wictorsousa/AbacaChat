from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    topics_server_port: int = 8086
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5439/abacachat_topics"
    rabbitmq_url: str = "amqp://guest:guest@localhost:5672/"
    rabbitmq_exchange_events: str = "abacachat.events"
    rabbitmq_exchange_audit: str = "audit.exchange"
    jwt_secret: str = "dev-jwt-secret-change-in-production-32bytes!"

    class Config:
        env_file = ".env"


settings = Settings()
