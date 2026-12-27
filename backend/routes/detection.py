from pathlib import Path
from shutil import copyfileobj

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
import json
import time
from sqlalchemy.orm import Session

from ..ai.vehicle_detection import normalize_detections
from ..ai.vehicle_tracking import summarize_tracks
from ..database import get_db
from ..models import City, VehicleDetection
from ..schemas import DetectionRequest
from ..utils.timezone import ist_iso
from ..ai.camera_processor import (
    UPLOADS_DIR,
    create_job,
    get_job,
    list_jobs,
    pause_job,
    resume_job,
    start_job,
    stop_job,
)


router = APIRouter(prefix="/api/detections", tags=["Vehicle Detection"])


@router.get("/latest/{city_id}")
def latest(city_id: str, db: Session = Depends(get_db)):
    if not db.query(City).filter(City.id == city_id).first():
        raise HTTPException(status_code=404, detail="City not found")
    row = db.query(VehicleDetection).filter(VehicleDetection.city_id == city_id).order_by(VehicleDetection.created_at.desc()).first()
    if row:
        counts = row.detected_counts or {}
    else:
        counts = {"cars": 34, "motorcycles": 27, "scooters": 16, "autoRickshaws": 12, "eRickshaws": 8, "buses": 4, "ambulances": 1}
    return {
        "cityId": city_id,
        "cameraId": row.camera_id if row else "CAM-HZ-01",
        "detectedVehicles": counts,
        "timestamp": ist_iso(row.created_at if row else None),
        "live": bool(row),
        "source": "YOLOv8n demonstration",
    }


@router.post("")
def ingest(payload: DetectionRequest, db: Session = Depends(get_db)):
    if not db.query(City).filter(City.id == payload.cityId).first():
        raise HTTPException(status_code=404, detail="City not found")
    detections = [item.model_dump() for item in payload.detections]
    counts = normalize_detections(detections)
    confidence_avg = sum(item["confidence"] for item in detections) / len(detections) if detections else None
    row = VehicleDetection(
        city_id=payload.cityId,
        camera_id=payload.cameraId,
        frame_url=payload.frameUrl,
        model=payload.model,
        detections_json=summarize_tracks(detections),
        detected_counts=counts,
        confidence_avg=confidence_avg,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"accepted": True, "cityId": payload.cityId, "cameraId": payload.cameraId, "detectedVehicles": counts, "detectionCount": len(detections), "timestamp": ist_iso(row.created_at)}


@router.post("/camera/upload")
async def upload_camera_video(
    file: UploadFile = File(...),
    cityId: str = Form("lucknow"),
    direction: str = Form(...),
    laneCount: int = Form(3),
    laneCapacity: int = Form(12),
    laneRegions: str | None = Form(None),
):
    if Path(file.filename or "").suffix.lower() != ".mp4":
        raise HTTPException(status_code=400, detail="Only MP4 traffic videos are supported")
    if direction not in {"North", "South", "East", "West"}:
        raise HTTPException(status_code=400, detail="Direction must be North, South, East or West")
    if laneCount < 1 or laneCount > 8:
        raise HTTPException(status_code=400, detail="Lane count must be between 1 and 8")

    job_id = None
    import uuid

    job_id = uuid.uuid4().hex
    input_path = UPLOADS_DIR / f"{job_id}.mp4"
    with input_path.open("wb") as output:
        copyfileobj(file.file, output)

    parsed_regions = None
    if laneRegions:
        try:
            parsed_regions = json.loads(laneRegions)
            if not isinstance(parsed_regions, list) or len(parsed_regions) != laneCount:
                raise ValueError
        except (json.JSONDecodeError, ValueError):
            raise HTTPException(status_code=400, detail="laneRegions must be a JSON array matching laneCount")
    job = create_job(
        cityId,
        direction,
        laneCount,
        str(input_path),
        file.filename or "traffic.mp4",
        job_id,
        lane_capacity=max(1, laneCapacity),
        lane_regions=parsed_regions,
    )
    return get_job(job_id)


@router.get("/camera/jobs")
def camera_jobs():
    return {"jobs": list_jobs()}


@router.get("/camera/jobs/{job_id}")
def camera_job(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    return job


@router.post("/camera/jobs/{job_id}/start")
def camera_start(job_id: str):
    job = start_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    return job


@router.post("/camera/jobs/{job_id}/pause")
def camera_pause(job_id: str):
    job = pause_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    return job


@router.post("/camera/jobs/{job_id}/resume")
def camera_resume(job_id: str):
    job = resume_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    return job


@router.post("/camera/jobs/{job_id}/stop")
def camera_stop(job_id: str):
    job = stop_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    return job


@router.get("/camera/jobs/{job_id}/input")
def camera_input(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    from ..ai.camera_processor import JOBS

    input_path = JOBS[job_id]["inputPath"]
    if not Path(input_path).exists():
        raise HTTPException(status_code=404, detail="Input video not found")
    return FileResponse(input_path, media_type="video/mp4")


@router.get("/camera/jobs/{job_id}/video")
def camera_video(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Camera job not found")
    from ..ai.camera_processor import JOBS

    processed_path = JOBS[job_id]["processedPath"]
    if not Path(processed_path).exists():
        raise HTTPException(status_code=404, detail="Processed video is not ready")
    return FileResponse(processed_path, media_type="video/mp4")


@router.get("/camera/jobs/{job_id}/live")
def camera_live(job_id: str):
    from ..ai.camera_processor import JOBS, JOBS_LOCK

    if job_id not in JOBS:
        raise HTTPException(status_code=404, detail="Camera job not found")

    def frames():
        while True:
            with JOBS_LOCK:
                job = JOBS.get(job_id)
                frame = job.get("_liveFrame") if job else None
                status = job.get("status") if job else "stopped"
            if frame:
                yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + frame + b"\r\n"
            if status in {"completed", "stopped", "error"}:
                break
            time.sleep(0.1)

    return StreamingResponse(frames(), media_type="multipart/x-mixed-replace; boundary=frame")
