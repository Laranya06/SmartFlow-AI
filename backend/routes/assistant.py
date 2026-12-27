from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import City
from ..schemas import VoiceRequest
from ..services.voice_service import voice_answer


router = APIRouter(prefix="/api/voice", tags=["Voice Assistant"])


@router.post("/query")
def query(payload: VoiceRequest, db: Session = Depends(get_db)):
    city = db.query(City).filter(City.id == payload.cityId).first()
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    answer, locale = voice_answer(payload.question, payload.language, city.name, payload.simulationState)
    return {"answer": answer, "language": payload.language, "voiceLocale": locale, "cityId": payload.cityId, "live": True}


@router.get("/status")
def status():
    return {"available": True, "languages": ["en-IN", "hi-IN"], "liveBackend": True}
