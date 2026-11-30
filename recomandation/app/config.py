from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    recommendation_server_port: int = 8085
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5437/abacachat_recommendation"
    rabbitmq_url: str = "amqp://guest:guest@localhost:5672/"
    jwt_secret: str = "secret"

    class Config:
        env_file = ".env"


settings = Settings()
