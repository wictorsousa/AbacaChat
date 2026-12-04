import re
import secrets
import unicodedata


def generate_slug(prefix: str, text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text)
    normalized = normalized.encode("ascii", "ignore").decode("ascii")
    normalized = re.sub(r"[^a-zA-Z0-9]+", "-", normalized).strip("-").lower()
    normalized = normalized or prefix
    return f"{prefix}-{normalized[:50]}-{secrets.token_hex(3)}"
