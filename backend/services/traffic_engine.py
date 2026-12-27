from sqlalchemy.orm import Session

from ..models import RoadSegment


def road_network(db: Session, city_id: str):
    roads = db.query(RoadSegment).filter(RoadSegment.city_id == city_id).all()
    return [
        {
            "id": road.edge_id,
            "from": road.from_node,
            "to": road.to_node,
            "roadName": road.name,
            "name": road.name,
            "distanceKm": road.distance_km,
            "lanes": road.lanes,
            "capacity": road.capacity,
            "currentVehicles": road.current_vehicles,
            "densityPercent": road.density_percent,
            "density": road.density_percent,
            "averageSpeedKph": road.average_speed_kph,
            "available": road.available,
            "closed": road.closed,
            "closedDirections": road.closed_directions or [],
            "blockedLanesByDirection": road.blocked_lanes or {},
            "accident": road.accident,
            "waterlogging": road.waterlogging,
            "construction": road.construction,
            "closureReason": road.closure_reason,
            "closureMode": road.closure_mode,
        }
        for road in roads
    ]


def find_road(db: Session, city_id: str, road_id: str) -> RoadSegment:
    return db.query(RoadSegment).filter(
        RoadSegment.city_id == city_id,
        RoadSegment.edge_id == road_id,
    ).first()
