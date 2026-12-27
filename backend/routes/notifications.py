from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Notification, User
from ..utils.auth import get_current_user
from ..utils.timezone import ist_iso


router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


@router.get("")
def notifications(cityId: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    query = db.query(Notification)
    if cityId:
        query = query.filter(Notification.city_id == cityId)
    if user:
        query = query.filter(Notification.user_id == user.id)
    rows = query.order_by(Notification.created_at.desc()).limit(100).all()
    return [{
        "id": row.id,
        "title": row.title,
        "message": row.message,
        "category": row.category,
        "read": row.read,
        "createdAt": ist_iso(row.created_at),
    } for row in rows]
