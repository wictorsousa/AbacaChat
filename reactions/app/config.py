from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    reactions_server_port: int = 8087
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5440/abacachat_reactions"
    rabbitmq_url: str = "amqp://guest:guest@localhost:5672/"
    rabbitmq_exchange_events: str = "abacachat.events"
    rabbitmq_exchange_audit: str = "audit.exchange"
    jwt_secret: str = "dev-jwt-secret-change-in-production-32bytes!"

    class Config:
        env_file = ".env"


settings = Settings()
