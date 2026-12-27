from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AmbulanceEvent
from ..schemas import AmbulanceRequest
from ..utils.auth import require_roles


router = APIRouter(prefix="/api/ambulance", tags=["Ambulance"])


@router.get("/priority/{city_id}")
def priority_state(city_id: str, db: Session = Depends(get_db)):
    event = db.query(AmbulanceEvent).filter(AmbulanceEvent.city_id == city_id, AmbulanceEvent.status != "cleared").order_by(AmbulanceEvent.created_at.desc()).first()
    if not event:
        return {"cityId": city_id, "active": False, "vehicleType": "Ambulance", "status": "Standby", "direction": None, "route": []}
    return {"cityId": city_id, "active": event.status != "cleared", "vehicleType": "Ambulance", "status": event.status, "direction": event.direction, "route": event.route_edges}


@router.post("/priority")
def request_priority(payload: AmbulanceRequest, db: Session = Depends(get_db), operator=Depends(require_roles("TRAFFIC_OPERATOR", "ADMINISTRATOR"))):
    import time
    request_id = f"amb-{payload.vehicleId.lower()}-{int(time.time())}"
    event = AmbulanceEvent(city_id=payload.cityId, request_id=request_id, vehicle_id=payload.vehicleId, origin_node=payload.originNode, destination_node=payload.destinationNode, direction=payload.direction, speed_kph=payload.speedKph, route_edges=payload.routeEdges, status="queued")
    db.add(event)
    db.commit()
    return {"accepted": True, "requestId": request_id, "status": "queued", "clearanceRequired": True}


@router.post("/priority/{request_id}/clear")
def clear_priority(request_id: str, db: Session = Depends(get_db), operator=Depends(require_roles("TRAFFIC_OPERATOR", "ADMINISTRATOR"))):
    event = db.query(AmbulanceEvent).filter(AmbulanceEvent.request_id == request_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Ambulance request not found")
    event.status = "cleared"
    event.cleared_at = datetime.utcnow()
    db.commit()
    return {"accepted": True, "cityId": event.city_id, "requestId": request_id, "status": "Cleared"}
