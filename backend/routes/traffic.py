from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AutomationLog, City, Intersection
from ..schemas import RoadActionRequest
from ..services.traffic_engine import find_road, road_network
from ..utils.auth import require_roles


router = APIRouter(prefix="/api", tags=["Traffic"])


@router.get("/cities")
def cities(db: Session = Depends(get_db)):
    rows = db.query(City).order_by(City.name).all()
    return {"cities": [{"id": row.id, "name": row.name, "state": row.state} for row in rows]}


@router.get("/cities/{city_id}")
def city_detail(city_id: str, db: Session = Depends(get_db)):
    city = db.query(City).filter(City.id == city_id).first()
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    intersections = db.query(Intersection).filter(Intersection.city_id == city_id).all()
    intersections_map = {
            row.node_id: {"name": row.name, "x": row.x, "y": row.y, "vehicles": row.vehicles, "density": row.density, "signal": row.signal, "countdown": row.countdown}
            for row in intersections
        }
    edge_layout = {
        "AB": (276, 151), "BC": (616, 151), "DE": (273, 421),
        "EF": (616, 421), "AD": (146, 343), "BE": (486, 343),
        "CF": (826, 343),
    }
    roads = road_network(db, city_id)
    road_segments = []
    for road in roads:
        x, y = edge_layout.get(road["id"], (0, 0))
        road_segments.append({**road, "x": x, "y": y, "minutes": max(1, round(road["distanceKm"] / max(3, road["averageSpeedKph"]) * 60))})
    return {
        "id": city.id,
        "name": city.name,
        "state": city.state,
        "hospital": city.hospital,
        "park": city.park,
        "weather": {"temperatureC": city.temperature_c, "condition": city.weather, "advisory": city.weather_advisory},
        "intersections": intersections_map,
        "intersectionIds": [row.node_id for row in sorted(intersections, key=lambda item: item.node_id)],
        "roadSegments": road_segments,
        "metrics": {"averageSpeed": 24, "roads": len(roads), "trips": "48.2k", "signalHealth": 94, "signalsOnline": 126, "signalsReview": 6, "signalsOffline": 2},
        "dataLabel": "SIMULATED DEMONSTRATION DATA · NOT LIVE",
    }


@router.get("/traffic/network/{city_id}")
def network(city_id: str, db: Session = Depends(get_db)):
    if not db.query(City).filter(City.id == city_id).first():
        raise HTTPException(status_code=404, detail="City not found")
    return {"cityId": city_id, "roads": road_network(db, city_id)}


@router.get("/traffic/state/{city_id}")
def traffic_state(city_id: str, db: Session = Depends(get_db)):
    if not db.query(City).filter(City.id == city_id).first():
        raise HTTPException(status_code=404, detail="City not found")
    intersections = db.query(Intersection).filter(Intersection.city_id == city_id).all()
    return {
        "cityId": city_id,
        "intersections": {
            row.node_id: {"name": row.name, "vehicles": row.vehicles, "density": row.density, "signal": row.signal, "countdown": row.countdown}
            for row in intersections
        },
        "network": {"cityId": city_id, "roads": road_network(db, city_id)},
    }


@router.post("/traffic/roads/{road_id}/actions")
def road_action(road_id: str, payload: RoadActionRequest, db: Session = Depends(get_db), operator=Depends(require_roles("TRAFFIC_OPERATOR", "ADMINISTRATOR"))):
    road = find_road(db, payload.cityId, road_id)
    if not road:
        raise HTTPException(status_code=404, detail="Road not found")
    action = payload.action
    if action == "increase_traffic":
        road.current_vehicles = min(road.capacity, road.current_vehicles + 4)
    elif action == "decrease_traffic":
        road.current_vehicles = max(0, road.current_vehicles - 4)
    elif action in {"close", "close_direction"}:
        if action == "close" and not payload.direction:
            road.closed = True
        elif payload.direction:
            road.closed_directions = list(set((road.closed_directions or []) + [payload.direction]))
    elif action == "reopen":
        if payload.direction:
            road.closed_directions = [item for item in (road.closed_directions or []) if item != payload.direction]
        else:
            road.closed = False
            road.closed_directions = []
    elif action == "block_lane":
        direction = payload.direction or f"{road.from_node}>{road.to_node}"
        blocked = dict(road.blocked_lanes or {})
        blocked[direction] = 1
        road.blocked_lanes = blocked
    elif action == "set_accident":
        road.accident = True
    elif action == "set_construction":
        road.construction = True
    elif action == "set_waterlogging":
        road.waterlogging = True
    elif action == "clear_incident":
        road.accident = road.construction = road.waterlogging = False
    else:
        raise HTTPException(status_code=400, detail="Unsupported road action")
    road.available = not road.closed
    road.closure_reason = payload.reason or road.closure_reason
    road.closure_mode = payload.closureMode or road.closure_mode
    road.density_percent = min(100, round(road.current_vehicles / max(1, road.capacity) * 100))
    db.add(AutomationLog(action=f"road.{action}", actor=getattr(operator, "email", "operator"), city_id=payload.cityId, details={"roadId": road_id, "reason": payload.reason}))
    db.commit()
    return {"accepted": True, "cityId": payload.cityId, "roadId": road_id, "action": action, "roadStatus": "closed" if road.closed else "open"}
