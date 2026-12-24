"""JWT(HS256) 与密码哈希，不引入额外运行时依赖。"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import timedelta

from backend.config import settings


def _b64e(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _b64d(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or hashlib.sha256(str(time.time_ns()).encode()).digest()[:16]
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 100_000)
    return f"pbkdf2_sha256${_b64e(salt)}${_b64e(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, salt, digest = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), _b64d(salt), 100_000)
        return hmac.compare_digest(candidate, _b64d(digest))
    except (ValueError, TypeError):
        return False


def create_access_token(subject: str, tenant_id: str, role: str) -> str:
    header = _b64e(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = {
        "sub": subject,
        "tid": tenant_id,
        "role": role,
        "exp": int(time.time()) + settings.access_token_expire_minutes * 60,
        "iat": int(time.time()),
    }
    body = _b64e(json.dumps(payload, separators=(",", ":")).encode())
    signing = f"{header}.{body}".encode()
    sig = _b64e(hmac.new(settings.jwt_secret.encode(), signing, hashlib.sha256).digest())
    return f"{header}.{body}.{sig}"


def decode_token(token: str) -> dict:
    try:
        header, body, sig = token.split(".")
        expected = _b64e(
            hmac.new(settings.jwt_secret.encode(), f"{header}.{body}".encode(), hashlib.sha256).digest()
        )
        if not hmac.compare_digest(sig, expected):
            raise ValueError("bad signature")
        payload = json.loads(_b64d(body))
        if payload.get("exp", 0) < time.time():
            raise ValueError("token expired")
        return payload
    except (ValueError, KeyError, json.JSONDecodeError) as exc:
        raise ValueError(f"invalid token: {exc}") from exc
