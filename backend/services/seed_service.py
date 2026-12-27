from sqlalchemy.orm import Session

from ..models import (
    AchievementBadge,
    City,
    CitizenReport,
    Intersection,
    RoadSegment,
    TrafficAnalytics,
    User,
    WeatherInformation,
)
from ..utils.auth import hash_password


CITY_SEEDS = {
    "lucknow": ("Lucknow", "Uttar Pradesh", ["Hazratganj", "Polytechnic Chauraha", "Gomti Nagar", "Charbagh", "Alambagh", "Indira Nagar"], "King George’s Medical University", "Janeshwar Mishra Park", 18, "Winter fog", "Visibility reduced"),
    "delhi": ("Delhi", "Delhi", ["Connaught Place", "Kashmere Gate", "Karol Bagh", "India Gate", "Lajpat Nagar", "Dwarka Sector 10"], "AIIMS New Delhi", "Lodhi Garden", 12, "Dense winter fog", "Low visibility"),
    "mumbai": ("Mumbai", "Maharashtra", ["Dadar T.T.", "Bandra Junction", "Andheri East", "CSMT Junction", "BKC Connector", "Powai Junction"], "KEM Hospital", "Sanjay Gandhi National Park", 29, "Humid, partly cloudy", "Coastal rain watch"),
    "bengaluru": ("Bengaluru", "Karnataka", ["Majestic", "Hebbal Flyover", "Whitefield Main Road", "KR Market", "Silk Board Junction", "Indiranagar 100 Feet Road"], "Victoria Hospital", "Cubbon Park", 23, "Partly cloudy", "Evening shower watch"),
    "hyderabad": ("Hyderabad", "Telangana", ["Abids Junction", "Secunderabad Clock Tower", "HITEC City", "Nampally", "Mehdipatnam", "Kukatpally Junction"], "Osmania General Hospital", "K.B.R. National Park", 28, "Warm, dry", "Heat and evening shower watch"),
}

EDGE_SEEDS = [
    ("AB", "A", "B", "Faizabad Road", 2.4, 24),
    ("BC", "B", "C", "Gomti Nagar Link", 3.1, 82),
    ("AD", "A", "D", "Mahatma Gandhi Marg", 2.8, 46),
    ("BE", "B", "E", "Shaheed Path Link", 3.2, 91),
    ("CF", "C", "F", "Ring Road", 2.6, 51),
    ("DE", "D", "E", "Kanpur Road", 2.4, 56),
    ("EF", "E", "F", "LDA Road", 3.0, 27),
]


def seed_database(db: Session) -> None:
    if db.query(City).first():
        return

    demo_admin = User(name="Aarav Sharma", email="admin@smartflow.example", password_hash=hash_password("SmartFlow!123"), role="ADMINISTRATOR", xp=3910)
    demo_operator = User(name="Lucknow Operations", email="operator@smartflow.example", password_hash=hash_password("SmartFlow!123"), role="TRAFFIC_OPERATOR", xp=4280)
    db.add_all([demo_admin, demo_operator])

    for city_id, (name, state, names, hospital, park, temp, condition, advisory) in CITY_SEEDS.items():
        city = City(id=city_id, name=name, state=state, hospital=hospital, park=park, temperature_c=temp, weather=condition, weather_advisory=advisory)
        db.add(city)
        positions = [("A", 160, 170), ("B", 500, 170), ("C", 840, 170), ("D", 160, 440), ("E", 500, 440), ("F", 840, 440)]
        node_density = [32, 56, 76, 44, 82, 28]
        for index, (node_id, x, y) in enumerate(positions):
            db.add(Intersection(city_id=city_id, node_id=node_id, name=names[index], x=x, y=y, vehicles=[28, 20, 46, 19, 61, 22][index], density=node_density[index], signal="red" if node_id in ("C", "E") else "green", countdown=[18, 22, 12, 9, 21, 14][index]))
        for edge_id, from_node, to_node, road_name, distance, density in EDGE_SEEDS:
            city_name = road_name
            if city_id != "lucknow":
                city_name = f"{name} {road_name}"
            road = RoadSegment(
                id=f"{city_id}-{edge_id}",
                city_id=city_id,
                edge_id=edge_id,
                name=city_name,
                from_node=from_node,
                to_node=to_node,
                distance_km=distance,
                lanes=2,
                capacity=20,
                current_vehicles=round(20 * density / 100),
                density_percent=density,
                average_speed_kph=max(7, 42 - density // 3),
                available=not (city_id == "lucknow" and edge_id == "DE"),
                closed=city_id == "lucknow" and edge_id == "DE",
                accident=edge_id == "BC",
                waterlogging=edge_id == "AD",
                construction=edge_id == "DE",
                closure_reason="Construction work" if edge_id == "DE" else None,
                closure_mode="indefinite" if edge_id == "DE" else None,
            )
            db.add(road)
        db.add(WeatherInformation(city_id=city_id, temperature_c=temp, condition=condition, advisory=advisory, live=False))
        db.add(TrafficAnalytics(city_id=city_id, metric="average_speed", value=24, unit="km/h"))

    db.add_all([
        AchievementBadge(code="FIRST_REPORT", name="First Reporter", description="Submit your first verified report", points=50),
        AchievementBadge(code="ROAD_GUARDIAN", name="Road Guardian", description="Submit 10 verified reports", points=500),
        AchievementBadge(code="EMERGENCY_READY", name="Emergency Ready", description="Support an emergency response", points=250),
    ])
    db.add(CitizenReport(id="lucknow-report-1", city_id="lucknow", reporter_name="Priya Verma", report_type="Road obstruction", location="Alambagh · Kanpur Road", details="Pothole reported near the left lane", status="Verified", verification="verified", xp_awarded=50))
    db.commit()
