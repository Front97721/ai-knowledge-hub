"""认证 API：登录、当前用户、退出、忘记密码。

- 登录成功 / 失败 / 退出 / 密码重置统一写 `audit_log`（source=system），与平台留痕一致
- 进程内失败锁定：同一来源 + 邮箱连续 5 次失败后 60 秒内拒绝（演示级，可换 Redis）
- 找回密码：6 位邮箱验证码（10 分钟有效、60 秒重发冷却、最多 5 次校验），演示环境无邮件服务，
  验证码随响应 `demo_code` 返回；未注册邮箱返回相同文案避免账号枚举
- JWT 无状态，退出由前端清除 token；后端只负责审计留痕
"""
from __future__ import annotations

import secrets
import time
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.audit.service import write_audit
from backend.auth.deps import CurrentUser, get_current_user
from backend.auth.security import create_access_token, hash_password, verify_password
from backend.config import settings
from backend.db.base import get_db
from backend.db import models as m
from backend.schemas import (
    ForgotPasswordRequest, ForgotPasswordResponse, LoginRequest,
    ResetPasswordRequest, TokenResponse, UserOut,
)

router = APIRouter(prefix="/api/auth", tags=["认证"])

_FAILS: dict[str, list[float]] = defaultdict(list)
_MAX_FAILS = 5
_WINDOW = 60

_CODES: dict[str, dict] = {}  # email -> {"code", "exp", "sent", "attempts"}
_CODE_TTL = 600
_RESEND_COOLDOWN = 60
_MAX_CODE_ATTEMPTS = 5


def _client_key(request: Request, email: str) -> str:
    host = request.client.host if request.client else "unknown"
    return f"{host}:{email.lower()}"


def _recent_failures(key: str) -> list[float]:
    now = time.time()
    return [t for t in _FAILS[key] if now - t < _WINDOW]


def _audit_tenant(db: Session, user: m.User | None) -> str:
    if user:
        return user.tenant_id
    tenant = db.execute(select(m.Tenant)).scalars().first()
    return tenant.id if tenant else ""


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = (payload.email or "").strip().lower()
    key = _client_key(request, email)
    fails = _recent_failures(key)
    if len(fails) >= _MAX_FAILS:
        raise HTTPException(status_code=429, detail="登录失败次数过多，请 60 秒后重试")

    user = db.execute(select(m.User).where(m.User.email == email)).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.hashed_password):
        _FAILS[key] = fails + [time.time()]
        write_audit(
            db, tenant_id=_audit_tenant(db, user), actor=email or "unknown",
            action="登录失败", target=email or "unknown",
            detail=f"密码错误或账号不存在 · 来源 {key.split(':')[0]} · 连续失败 {len(fails) + 1} 次",
            source="system",
        )
        db.commit()
        raise HTTPException(status_code=401, detail="邮箱或密码错误")

    _FAILS.pop(key, None)
    token = create_access_token(user.id, user.tenant_id, user.role)
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name,
        action="用户登录", target=user.email,
        detail=f"角色 {user.role} · JWT 有效期 {settings.access_token_expire_minutes} 分钟",
        source="system", after={"role": user.role, "token_type": "bearer"},
    )
    db.commit()
    return TokenResponse(access_token=token, role=user.role, name=user.name)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser = Depends(get_current_user)):
    return UserOut(id=user.id, email=user.email, name=user.name, role=user.role)


@router.post("/logout")
def logout(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name,
        action="退出登录", target=user.email, detail="用户主动退出登录", source="system",
    )
    db.commit()
    return {"ok": True}


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """申请重置密码验证码。未注册邮箱返回相同文案，避免账号枚举。"""
    email = (payload.email or "").strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="请输入有效的邮箱地址")

    now = time.time()
    prev = _CODES.get(email)
    if prev and now - prev["sent"] < _RESEND_COOLDOWN:
        wait = int(_RESEND_COOLDOWN - (now - prev["sent"])) + 1
        raise HTTPException(status_code=429, detail=f"验证码发送过于频繁，请 {wait} 秒后重试")

    user = db.execute(select(m.User).where(m.User.email == email)).scalar_one_or_none()
    code = f"{secrets.randbelow(900000) + 100000}" if user else None
    if user:
        _CODES[email] = {"code": code, "exp": now + _CODE_TTL, "sent": now, "attempts": 0}

    write_audit(
        db, tenant_id=_audit_tenant(db, user), actor=user.name if user else email,
        action="申请密码重置", target=email,
        detail="已生成 10 分钟有效的邮箱验证码（演示环境直接展示）" if user else "非注册邮箱，未发送验证码",
        source="system",
    )
    db.commit()
    return ForgotPasswordResponse(
        ok=True,
        message="若邮箱已注册，验证码已生成（10 分钟内有效）",
        demo_code=code,
        resend_after=_RESEND_COOLDOWN,
    )


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    """凭邮箱验证码重置登录密码，并清除该邮箱的登录失败锁定。"""
    email = (payload.email or "").strip().lower()
    code = (payload.code or "").strip()
    new_password = payload.new_password or ""
    if len(new_password) < 8 or len(new_password) > 64:
        raise HTTPException(status_code=400, detail="新密码长度需为 8–64 位")

    entry = _CODES.get(email)
    now = time.time()
    if not entry or now > entry["exp"] or entry["attempts"] >= _MAX_CODE_ATTEMPTS:
        _CODES.pop(email, None)
        write_audit(
            db, tenant_id=_audit_tenant(db, None), actor=email,
            action="重置密码失败", target=email, detail="验证码不存在、已过期或尝试次数超限", source="system",
        )
        db.commit()
        raise HTTPException(status_code=400, detail="验证码错误或已过期，请重新获取")

    user = db.execute(select(m.User).where(m.User.email == email)).scalar_one_or_none()
    if not user:
        _CODES.pop(email, None)
        raise HTTPException(status_code=400, detail="验证码错误或已过期，请重新获取")

    if not secrets.compare_digest(code, entry["code"]):
        entry["attempts"] += 1
        write_audit(
            db, tenant_id=user.tenant_id, actor=user.name,
            action="重置密码失败", target=email,
            detail=f"验证码不匹配 · 第 {entry['attempts']} 次尝试", source="system",
        )
        db.commit()
        raise HTTPException(status_code=400, detail="验证码错误或已过期，请重新获取")

    if verify_password(new_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="新密码不能与当前密码相同")

    user.hashed_password = hash_password(new_password)
    _CODES.pop(email, None)
    for key in list(_FAILS):
        if key.endswith(":" + email):
            _FAILS.pop(key, None)
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name,
        action="重置密码", target=user.email,
        detail="通过邮箱验证码重置登录密码 · 已解除该邮箱登录失败锁定", source="system",
    )
    db.commit()
    return {"ok": True, "message": "密码已重置，请使用新密码登录"}
