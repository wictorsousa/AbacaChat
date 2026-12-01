import os
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from src.database import db
from src.loader import load_module

CONTROLLERS_DIR = Path(__file__).resolve().parent / "controllers"


@asynccontextmanager
async def lifespan(_: FastAPI):
    await db.connect()
    try:
        yield
    finally:
        await db.disconnect()


app = FastAPI(
    title="AbacaChat Kernel API",
    description="API do kernel do AbacaChat",
    version="1.0.0",
    lifespan=lifespan,
)

for controller_path in sorted(CONTROLLERS_DIR.glob("*.controller.py")):
    module_name = controller_path.name.removesuffix(".py").replace(".", "_")
    module = load_module(controller_path, module_name)
    app.include_router(module.router)


if __name__ == "__main__":
    uvicorn.run(
        app,
        host="0.0.0.0",
        port=int(os.getenv("KERNEL_SERVER_PORT", "8000")),
    )
