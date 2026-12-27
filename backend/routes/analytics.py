from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import TrafficAnalytics
from ..utils.auth import require_roles


router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/{city_id}")
def analytics(city_id: str, db: Session = Depends(get_db), operator=Depends(require_roles("TRAFFIC_OPERATOR", "ADMINISTRATOR"))):
    rows = db.query(TrafficAnalytics).filter(TrafficAnalytics.city_id == city_id).all()
    return {
        "cityId": city_id,
        "metrics": [{"metric": row.metric, "value": row.value, "unit": row.unit, "recordedAt": row.recorded_at.isoformat()} for row in rows],
    }
