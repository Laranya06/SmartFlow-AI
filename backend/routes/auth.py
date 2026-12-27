from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import User
from ..schemas import LoginRequest, RegisterRequest, TokenResponse
from ..utils.auth import create_access_token, get_current_user, hash_password, require_roles, verify_password


router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenResponse)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = str(payload.email).strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account already exists with this email")
    user = User(name=payload.name.strip(), email=email, password_hash=hash_password(payload.password), role="CITIZEN")
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account already exists with this email") from exc
    db.refresh(user)
    token, expires = create_access_token(user.email, user.role)
    return {"access_token": token, "expires_in": expires, "user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role}}


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == str(payload.email).lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    token, expires = create_access_token(user.email, user.role)
    return {"access_token": token, "expires_in": expires, "user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role}}


@router.post("/logout")
def logout():
    return {"accepted": True, "message": "Logged out"}


@router.get("/me")
def profile(user: User = Depends(get_current_user)):
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return {"id": user.id, "name": user.name, "email": user.email, "role": user.role, "xp": user.xp, "isActive": user.is_active}


@router.patch("/users/{user_id}/role")
def update_role(user_id: int, role: str, db: Session = Depends(get_db), admin: User = Depends(require_roles("ADMINISTRATOR"))):
    if role not in {"CITIZEN", "TRAFFIC_OPERATOR", "ADMINISTRATOR"}:
        raise HTTPException(status_code=400, detail="Invalid role")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.role = role
    db.commit()
    return {"id": user.id, "name": user.name, "role": user.role}
