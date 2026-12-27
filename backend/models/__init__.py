from datetime import datetime
from enum import Enum

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from ..database import Base


def utcnow():
    return datetime.utcnow()


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    name = Column(String(120), nullable=False)
    email = Column(String(180), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(32), nullable=False, default="CITIZEN")
    is_active = Column(Boolean, default=True)
    xp = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)
    reports = relationship("CitizenReport", back_populates="user")
    achievements = relationship("UserAchievement", back_populates="user")


class City(Base):
    __tablename__ = "cities"
    id = Column(String(64), primary_key=True)
    name = Column(String(120), nullable=False)
    state = Column(String(120), nullable=False)
    hospital = Column(String(180))
    park = Column(String(180))
    temperature_c = Column(Float)
    weather = Column(String(120))
    weather_advisory = Column(Text)
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime, default=utcnow)
    intersections = relationship("Intersection", back_populates="city")
    roads = relationship("RoadSegment", back_populates="city")


class Intersection(Base):
    __tablename__ = "intersections"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    node_id = Column(String(16), nullable=False)
    name = Column(String(180), nullable=False)
    x = Column(Float)
    y = Column(Float)
    vehicles = Column(Integer, default=0)
    density = Column(Integer, default=0)
    signal = Column(String(16), default="green")
    countdown = Column(Integer, default=0)
    city = relationship("City", back_populates="intersections")
    traffic_signals = relationship("TrafficSignalState", back_populates="intersection")


class RoadSegment(Base):
    __tablename__ = "road_segments"
    id = Column(String(64), primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    edge_id = Column(String(16), nullable=False)
    name = Column(String(180), nullable=False)
    from_node = Column(String(16), nullable=False)
    to_node = Column(String(16), nullable=False)
    distance_km = Column(Float, nullable=False)
    lanes = Column(Integer, default=2)
    capacity = Column(Integer, default=20)
    current_vehicles = Column(Integer, default=0)
    density_percent = Column(Integer, default=0)
    average_speed_kph = Column(Float, default=30)
    available = Column(Boolean, default=True)
    closed = Column(Boolean, default=False)
    closed_directions = Column(JSON, default=list)
    blocked_lanes = Column(JSON, default=dict)
    accident = Column(Boolean, default=False)
    construction = Column(Boolean, default=False)
    waterlogging = Column(Boolean, default=False)
    closure_reason = Column(String(180))
    closure_mode = Column(String(32))
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)
    city = relationship("City", back_populates="roads")


class VehicleDetection(Base):
    __tablename__ = "vehicle_detections"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    camera_id = Column(String(64))
    frame_url = Column(String(255))
    model = Column(String(64), default="YOLOv8n")
    detections_json = Column(JSON, default=list)
    detected_counts = Column(JSON, default=dict)
    confidence_avg = Column(Float)
    created_at = Column(DateTime, default=utcnow)


class TrafficObservation(Base):
    __tablename__ = "traffic_observations"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    intersection_id = Column(Integer, ForeignKey("intersections.id"))
    road_segment_id = Column(String(64), ForeignKey("road_segments.id"))
    vehicle_count = Column(Integer, default=0)
    density_percent = Column(Integer, default=0)
    average_speed_kph = Column(Float)
    observed_at = Column(DateTime, default=utcnow)


class TrafficSignalState(Base):
    __tablename__ = "traffic_signal_states"
    id = Column(Integer, primary_key=True)
    intersection_id = Column(Integer, ForeignKey("intersections.id"), nullable=False)
    state = Column(String(16), nullable=False)
    countdown = Column(Integer, default=0)
    active_direction = Column(String(32))
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)
    intersection = relationship("Intersection", back_populates="traffic_signals")


class AmbulanceEvent(Base):
    __tablename__ = "ambulance_events"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    request_id = Column(String(64), unique=True, nullable=False)
    vehicle_id = Column(String(64))
    origin_node = Column(String(16))
    destination_node = Column(String(16))
    direction = Column(String(32))
    speed_kph = Column(Float)
    route_edges = Column(JSON, default=list)
    status = Column(String(32), default="queued")
    clearance_required = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)
    cleared_at = Column(DateTime)


class EmergencyRoute(Base):
    __tablename__ = "emergency_routes"
    id = Column(Integer, primary_key=True)
    ambulance_event_id = Column(Integer, ForeignKey("ambulance_events.id"))
    nodes = Column(JSON, default=list)
    edges = Column(JSON, default=list)
    distance_km = Column(Float)
    minutes = Column(Float)
    created_at = Column(DateTime, default=utcnow)


class CitizenReport(Base):
    __tablename__ = "citizen_reports"
    id = Column(String(64), primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"))
    reporter_name = Column(String(120))
    report_type = Column(String(120), nullable=False)
    location = Column(String(180))
    details = Column(Text)
    status = Column(String(32), default="In review")
    verification = Column(String(32), default="pending")
    xp_awarded = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)
    user = relationship("User", back_populates="reports")


class RoadIncident(Base):
    __tablename__ = "road_incidents"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    road_segment_id = Column(String(64), ForeignKey("road_segments.id"))
    incident_type = Column(String(64), nullable=False)
    severity = Column(String(32), default="Medium")
    status = Column(String(32), default="Active")
    description = Column(Text)
    created_at = Column(DateTime, default=utcnow)
    resolved_at = Column(DateTime)


class Notification(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    city_id = Column(String(64), ForeignKey("cities.id"))
    title = Column(String(180), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(64), default="traffic")
    read = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)


class WeatherInformation(Base):
    __tablename__ = "weather_information"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    temperature_c = Column(Float)
    condition = Column(String(120))
    advisory = Column(Text)
    observed_at = Column(DateTime, default=utcnow)
    live = Column(Boolean, default=False)


class RewardTransaction(Base):
    __tablename__ = "reward_transactions"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    points = Column(Integer, nullable=False)
    reason = Column(String(180), nullable=False)
    reference_id = Column(String(64))
    created_at = Column(DateTime, default=utcnow)


class AchievementBadge(Base):
    __tablename__ = "achievement_badges"
    id = Column(Integer, primary_key=True)
    code = Column(String(64), unique=True, nullable=False)
    name = Column(String(120), nullable=False)
    description = Column(Text)
    points = Column(Integer, default=0)


class UserAchievement(Base):
    __tablename__ = "user_achievements"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    badge_id = Column(Integer, ForeignKey("achievement_badges.id"), nullable=False)
    earned_at = Column(DateTime, default=utcnow)
    user = relationship("User", back_populates="achievements")


class AutomationLog(Base):
    __tablename__ = "automation_logs"
    id = Column(Integer, primary_key=True)
    action = Column(String(120), nullable=False)
    actor = Column(String(120))
    city_id = Column(String(64), ForeignKey("cities.id"))
    details = Column(JSON, default=dict)
    result = Column(String(32), default="success")
    created_at = Column(DateTime, default=utcnow)


class TrafficAnalytics(Base):
    __tablename__ = "traffic_analytics"
    id = Column(Integer, primary_key=True)
    city_id = Column(String(64), ForeignKey("cities.id"), nullable=False)
    metric = Column(String(120), nullable=False)
    value = Column(Float, nullable=False)
    unit = Column(String(32))
    recorded_at = Column(DateTime, default=utcnow)
