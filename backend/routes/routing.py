from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Intersection
from ..schemas import RouteRequest
from ..services.route_optimizer import plan_routes


router = APIRouter(prefix="/api/routes", tags=["Routing"])


@router.post("/plan")
def plan(payload: RouteRequest, db: Session = Depends(get_db)):
    intersections = db.query(Intersection).filter(Intersection.city_id == payload.cityId).all()
    name_to_node = {row.name: row.node_id for row in intersections}
    origin = name_to_node.get(payload.origin, "A")
    destination = name_to_node.get(payload.destination, "F")
    routes = plan_routes(db, payload.cityId, origin, destination)
    return {"cityId": payload.cityId, "routes": routes}
