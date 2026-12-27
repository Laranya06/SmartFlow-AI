from heapq import heappop, heappush
from sqlalchemy.orm import Session

from ..models import RoadSegment


def edge_open(road: RoadSegment, origin: str, destination: str) -> bool:
    closed_directions = road.closed_directions or []
    if road.closed:
        return False
    direction = f"{origin}>{destination}"
    return direction not in closed_directions


def plan_routes(db: Session, city_id: str, origin_node: str, destination_node: str, limit: int = 3):
    roads = db.query(RoadSegment).filter(RoadSegment.city_id == city_id).all()
    if origin_node == destination_node:
        return [{"nodes": [origin_node], "edges": [], "distanceKm": 0, "minutes": 0, "closedRoadExcluded": True}]

    distances = {origin_node: 0}
    previous = {}
    queue = [(0, origin_node)]
    while queue:
        distance, node = heappop(queue)
        if distance != distances.get(node):
            continue
        if node == destination_node:
            break
        for road in roads:
            next_node = None
            if road.from_node == node:
                next_node = road.to_node
            elif road.to_node == node:
                next_node = road.from_node
            if next_node is None or not edge_open(road, node, next_node):
                continue
            cost = (road.distance_km / max(3, road.average_speed_kph)) * 60
            cost += road.density_percent * 0.035
            cost += 8 if road.accident else 0
            cost += 12 if road.waterlogging else 0
            cost += 6 if road.construction else 0
            candidate = distance + cost
            if candidate < distances.get(next_node, float("inf")):
                distances[next_node] = candidate
                previous[next_node] = (node, road)
                heappush(queue, (candidate, next_node))

    if destination_node not in previous and origin_node != destination_node:
        return []
    nodes = [destination_node]
    edges = []
    node = destination_node
    while node != origin_node:
        if node not in previous:
            return []
        prior, road = previous[node]
        edges.insert(0, road)
        nodes.insert(0, prior)
        node = prior
    distance_km = sum(road.distance_km for road in edges)
    minutes = round(distances[destination_node], 1)
    return [{"nodes": nodes, "edges": [road.edge_id for road in edges], "distanceKm": round(distance_km, 1), "minutes": minutes, "closedRoadExcluded": True}]
