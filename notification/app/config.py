from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    notification_server_port: int = 8084
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5436/abacachat_notification"
    rabbitmq_url: str = "amqp://guest:guest@localhost:5672/"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str = "dev-jwt-secret-change-in-production-32bytes!"

    class Config:
        env_file = ".env"

settings = Settings()