import base64
from typing import Annotated

from prisma import fields
from pydantic import BeforeValidator, PlainSerializer


def _decode_base64(value: object) -> object:
    if isinstance(value, fields.Base64):
        return value.decode()

    if not isinstance(value, str):
        return value

    try:
        return base64.b64decode(value, validate=True)
    except Exception as exc:
        raise ValueError("valor base64 invalido") from exc


def _encode_base64(value: bytes | None) -> str | None:
    if value is None:
        return None
    return base64.b64encode(value).decode("ascii")


Base64Bytes = Annotated[
    bytes,
    BeforeValidator(_decode_base64),
    PlainSerializer(_encode_base64, when_used="json"),
]
