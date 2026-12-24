"""FastAPI 依赖：当前用户、RBAC、租户隔离上下文。"""
from __future__ import annotations

from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from backend.auth.security import decode_token
from backend.db.base import get_db
from backend.db import models as m

ROLE_LEVEL = {"viewer": 0, "editor": 1, "admin": 2}


@dataclass
class CurrentUser:
    id: str
    tenant_id: str
    email: str
    name: str
    role: str

    @property
    def level(self) -> int:
        return ROLE_LEVEL.get(self.role, 0)


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CurrentUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="缺少 Bearer Token")
    try:
        payload = decode_token(authorization.split(" ", 1)[1].strip())
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    user = db.get(m.User, payload.get("sub", ""))
    if not user or user.tenant_id != payload.get("tid"):
        raise HTTPException(status_code=401, detail="用户不存在或租户不匹配")
    return CurrentUser(
        id=user.id,
        tenant_id=user.tenant_id,
        email=user.email,
        name=user.name,
        role=user.role,
    )


def require_role(min_role: str):
    """用法：user: CurrentUser = Depends(require_role('editor'))。"""

    def _dep(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if user.level < ROLE_LEVEL.get(min_role, 99):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="权限不足")
        return user

    return _dep
