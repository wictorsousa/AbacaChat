import asyncio
import sys

from prisma import Prisma


async def main() -> None:
    db = Prisma()
    await db.connect()
    try:
        database = await db.query_raw(
            "SELECT current_database() AS database, version() AS version"
        )
        tables = await db.query_raw(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
        )

        print(f"Conectado ao banco: {database[0]['database']}")
        print(f"Versao: {database[0]['version']}")
        print("Tabelas:")
        for table in tables:
            print(f"- {table['tablename']}")
    finally:
        await db.disconnect()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f"Falha ao verificar o banco: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
