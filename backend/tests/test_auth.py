import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.database import Base, get_db
from backend.main import app
from backend.models import User
from backend.services.seed_service import seed_database


@pytest.fixture
def auth_test_session():
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=test_engine)
    test_session = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    with test_session() as db:
        seed_database(db)
    try:
        yield test_session
    finally:
        test_engine.dispose()


@pytest.fixture
def auth_client(auth_test_session):
    def override_get_db():
        with auth_test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_demo_operator_is_seeded_with_a_password_hash(auth_test_session):
    with auth_test_session() as db:
        operator = db.query(User).filter(User.email == "operator@smartflow.example").one()
        assert operator.role == "TRAFFIC_OPERATOR"
        assert operator.is_active
        assert operator.password_hash.startswith("pbkdf2_sha256$")


def test_registration_accepts_demo_domain_and_rejects_duplicates(auth_client):
    password = secrets.token_urlsafe(18)
    payload = {"name": "New Citizen", "email": "Citizen@smartflow.example", "password": password}
    response = auth_client.post("/api/auth/register", json=payload)

    assert response.status_code == 200
    result = response.json()
    assert result["user"]["email"] == "citizen@smartflow.example"
    assert auth_client.get("/api/auth/me", headers={"Authorization": f"Bearer {result['access_token']}"}).json()["email"] == "citizen@smartflow.example"

    login = auth_client.post(
        "/api/auth/login",
        json={"email": "CITIZEN@smartflow.example", "password": password},
    )
    assert login.status_code == 200
    assert auth_client.get("/api/auth/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"}).json()["email"] == "citizen@smartflow.example"
    assert auth_client.post("/api/auth/login", json={"email": payload["email"], "password": f"{password}-wrong"}).status_code == 401
    assert auth_client.post("/api/auth/register", json=payload).status_code == 409


def test_invalid_registration_email_returns_validation_detail(auth_client):
    response = auth_client.post(
        "/api/auth/register",
        json={"name": "New Citizen", "email": "not-an-email", "password": secrets.token_urlsafe(18)},
    )

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"][-1] == "email"
