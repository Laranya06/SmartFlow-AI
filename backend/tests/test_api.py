from fastapi.testclient import TestClient

from backend.database import Base, SessionLocal, engine
from backend.main import app
from backend.services.seed_service import seed_database


def setup_module():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    seed_database(db)
    db.close()


client = TestClient(app)


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_cities():
    response = client.get("/api/cities")
    assert response.status_code == 200
    assert "lucknow" in [city["id"] for city in response.json()["cities"]]


def test_weather():
    response = client.get("/api/weather/lucknow")
    assert response.status_code == 200
    assert response.json()["cityId"] == "lucknow"


def test_lane_assignment_uses_bottom_coordinate():
    from backend.ai.camera_processor import lane_index

    regions = [
        {"start": 0.0, "end": 1 / 3},
        {"start": 1 / 3, "end": 2 / 3},
        {"start": 2 / 3, "end": 1.0},
    ]
    assert lane_index(150, 200, 300, 400, "North", regions) == 1
    assert lane_index(100, 100, 300, 400, "East", regions) == 0
