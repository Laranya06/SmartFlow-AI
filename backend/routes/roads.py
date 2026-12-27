from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import RoadIncident


router = APIRouter(prefix="/api/roads", tags=["Road Incidents"])


@router.get("/incidents/{city_id}")
def incidents(city_id: str, db: Session = Depends(get_db)):
    rows = db.query(RoadIncident).filter(RoadIncident.city_id == city_id).all()
    return [{"id": row.id, "roadSegmentId": row.road_segment_id, "incidentType": row.incident_type, "severity": row.severity, "status": row.status, "description": row.description, "createdAt": row.created_at.isoformat()} for row in rows]
