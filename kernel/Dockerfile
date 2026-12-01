FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV KERNEL_SERVER_PORT=8000

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl libatomic1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY prisma ./prisma
RUN DATABASE_URL="postgresql://postgres:postgres@localhost:5432/abacachat_kernel" \
    prisma generate --schema=prisma/schema.prisma

COPY main.py .
COPY src ./src

EXPOSE 8000

CMD ["sh", "-c", "prisma db push --schema=prisma/schema.prisma --skip-generate && python -m src.server"]
