from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import City, WeatherInformation
from ..utils.timezone import ist_iso


router = APIRouter(prefix="/api/weather", tags=["Weather"])


@router.get("/{city_id}")
def weather(city_id: str, db: Session = Depends(get_db)):
    city = db.query(City).filter(City.id == city_id).first()
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    row = db.query(WeatherInformation).filter(WeatherInformation.city_id == city_id).order_by(WeatherInformation.observed_at.desc()).first()
    return {
        "cityId": city.id,
        "cityName": city.name,
        "temperatureC": row.temperature_c if row else city.temperature_c,
        "condition": row.condition if row else city.weather,
        "advisory": row.advisory if row else city.weather_advisory,
        "live": bool(row.live) if row else False,
        "observedAt": ist_iso(row.observed_at if row else None),
    }


@router.get("/{city_id}/warnings")
def warnings(city_id: str, db: Session = Depends(get_db)):
    data = weather(city_id, db)
    return {"cityId": city_id, "live": data["live"], "warnings": [{"type": "advisory", "condition": data["condition"], "message": data["advisory"]}]}
