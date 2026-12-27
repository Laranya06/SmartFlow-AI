from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, EmailStr, Field


class ErrorResponse(BaseModel):
    message: str
    code: str = "VALIDATION_ERROR"
    details: Dict[str, Any] = Field(default_factory=dict)


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role: Literal["CITIZEN"] = "CITIZEN"


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: Dict[str, Any]


class RoadActionRequest(BaseModel):
    cityId: str = "lucknow"
    action: str
    reason: Optional[str] = None
    closureMode: Optional[str] = None
    direction: Optional[str] = None
    durationMinutes: Optional[int] = Field(default=None, ge=1, le=120)


class AmbulanceRequest(BaseModel):
    cityId: str = "lucknow"
    vehicleId: str = "AMB-04"
    originNode: str = "A"
    destinationNode: str = "F"
    direction: Optional[str] = None
    speedKph: Optional[float] = Field(default=48, ge=1, le=200)
    routeEdges: List[str] = Field(default_factory=list)


class RouteRequest(BaseModel):
    cityId: str = "lucknow"
    origin: str
    destination: str
    preference: str = "Fastest arrival"
    avoidTolls: bool = False


class ReportRequest(BaseModel):
    cityId: str = "lucknow"
    type: str
    location: str
    details: str
    reporterName: Optional[str] = None


class DetectionItem(BaseModel):
    vehicleType: str
    confidence: float = Field(ge=0, le=1)
    boundingBox: Dict[str, float]


class DetectionRequest(BaseModel):
    cityId: str = "lucknow"
    cameraId: Optional[str] = "CAM-HZ-01"
    frameUrl: Optional[str] = None
    model: str = "YOLOv8n"
    detections: List[DetectionItem] = Field(default_factory=list)


class VoiceRequest(BaseModel):
    cityId: str = "lucknow"
    language: str = "en"
    question: str
    simulationState: Dict[str, Any] = Field(default_factory=dict)
