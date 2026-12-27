from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from .config import FRONTEND_ORIGINS
from .database import Base, SessionLocal, engine
from .routes import analytics, ambulance, assistant, auth, automation, detection, notifications, reports, rewards, roads, routing, traffic, weather
from .services.seed_service import seed_database


app = FastAPI(
    title="SmartFlow AI API",
    description="Backend for SmartFlow AI intelligent traffic management",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()


@app.exception_handler(SQLAlchemyError)
async def database_error(request: Request, exc: SQLAlchemyError):
    return JSONResponse(status_code=500, content={"message": "Database operation failed", "code": "DATABASE_ERROR", "details": {}})


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "SmartFlow AI API"}


app.include_router(auth.router)
app.include_router(traffic.router)
app.include_router(detection.router)
app.include_router(ambulance.router)
app.include_router(routing.router)
app.include_router(roads.router)
app.include_router(reports.router)
app.include_router(rewards.router)
app.include_router(weather.router)
app.include_router(analytics.router)
app.include_router(notifications.router)
app.include_router(assistant.router)
app.include_router(automation.router)
