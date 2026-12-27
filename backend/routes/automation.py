from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AutomationLog
from ..utils.auth import require_roles


router = APIRouter(prefix="/api/automation", tags=["Automation"])


@router.get("/logs")
def logs(db: Session = Depends(get_db), admin=Depends(require_roles("ADMINISTRATOR", "TRAFFIC_OPERATOR"))):
    rows = db.query(AutomationLog).order_by(AutomationLog.created_at.desc()).limit(200).all()
    return [{
        "id": row.id,
        "action": row.action,
        "actor": row.actor,
        "cityId": row.city_id,
        "details": row.details,
        "result": row.result,
        "createdAt": row.created_at.isoformat(),
    } for row in rows]
