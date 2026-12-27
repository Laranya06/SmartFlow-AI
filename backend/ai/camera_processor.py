import json
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Dict

import cv2

from ..database import SessionLocal
from ..models import VehicleDetection
from ..utils.timezone import ist_iso


VIDEOS_DIR = Path(__file__).resolve().parent.parent / "videos"
UPLOADS_DIR = VIDEOS_DIR / "uploads"
PROCESSED_DIR = VIDEOS_DIR / "processed"
WEIGHTS_DIR = Path(__file__).resolve().parent.parent / "weights"

for directory in (UPLOADS_DIR, PROCESSED_DIR, WEIGHTS_DIR):
    directory.mkdir(parents=True, exist_ok=True)


VEHICLE_CLASSES = {
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}
CLASS_COUNTS = {
    "cars": 0,
    "motorcycles": 0,
    "buses": 0,
    "trucks": 0,
    "bicycles": 0,
}

JOBS: Dict[str, dict] = {}
JOBS_LOCK = threading.RLock()


def create_job(
    city_id: str,
    direction: str,
    lane_count: int,
    input_path: str,
    original_name: str,
    job_id: str | None = None,
    lane_capacity: int = 12,
    lane_regions: list[dict] | None = None,
) -> dict:
    job_id = job_id or uuid.uuid4().hex
    job = {
        "jobId": job_id,
        "cityId": city_id,
        "direction": direction,
        "laneCount": lane_count,
        "laneCapacity": max(1, lane_capacity),
        "laneRegions": lane_regions or [
            {"start": index / lane_count, "end": (index + 1) / lane_count}
            for index in range(lane_count)
        ],
        "status": "ready",
        "originalName": original_name,
        "inputUrl": f"/api/detections/camera/jobs/{job_id}/input",
        "processedUrl": f"/api/detections/camera/jobs/{job_id}/video",
        "progress": 0,
        "processedFrames": 0,
        "totalFrames": 0,
        "fps": 0,
        "counts": dict(CLASS_COUNTS),
        "totalCount": 0,
        "trackedIds": [],
        "laneDensities": [],
        "averageLaneDensities": [],
        "peakLaneDensities": [],
        "densityPercent": 0,
        "averageDensityPercent": 0,
        "peakDensityPercent": 0,
        "currentVisibleVehicles": 0,
        "confidenceAvg": None,
        "updatedAt": ist_iso(),
        "error": None,
        "inputPath": input_path,
        "processedPath": str(PROCESSED_DIR / f"{job_id}.mp4"),
        "_pauseEvent": threading.Event(),
        "_stopEvent": threading.Event(),
        "_thread": None,
        "_liveFrame": None,
    }
    job["_pauseEvent"].set()
    with JOBS_LOCK:
        JOBS[job_id] = job
    return public_job(job)


def public_job(job: dict) -> dict:
    return {key: value for key, value in job.items() if not key.startswith("_")}


def get_job(job_id: str) -> dict | None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        return public_job(job) if job else None


def list_jobs() -> list[dict]:
    with JOBS_LOCK:
        return [public_job(job) for job in sorted(JOBS.values(), key=lambda item: item["updatedAt"], reverse=True)]


def lane_index(bottom_x: float, bottom_y: float, width: int, height: int, direction: str, lane_regions: list[dict]) -> int:
    normalized_coordinate = bottom_x / max(1, width) if direction in {"North", "South"} else bottom_y / max(1, height)
    for index, region in enumerate(lane_regions):
        start = max(0.0, min(1.0, float(region.get("start", 0))))
        end = max(start, min(1.0, float(region.get("end", 1))))
        if start <= normalized_coordinate <= end:
            return index
    return max(0, min(len(lane_regions) - 1, round(normalized_coordinate * len(lane_regions))))


def draw_lane_boundaries(frame, width: int, height: int, direction: str, lane_regions: list[dict]) -> None:
    for index, region in enumerate(lane_regions):
        if index == 0:
            continue
        start = float(region.get("start", 0))
        if direction in {"North", "South"}:
            x = int(max(0, min(width, start * width)))
            cv2.line(frame, (x, 0), (x, height), (90, 230, 210), 2)
        else:
            y = int(max(0, min(height, start * height)))
            cv2.line(frame, (0, y), (width, y), (90, 230, 210), 2)


def store_summary(job: dict) -> None:
    db = SessionLocal()
    try:
        detection = VehicleDetection(
            city_id=job["cityId"],
            camera_id=f"{job['direction'].upper()}-{job['jobId'][:8]}",
            frame_url=job["processedUrl"],
            model="YOLOv8n+ByteTrack",
            detections_json={
                "trackedIds": job["trackedIds"],
                "laneDensities": job["laneDensities"],
                "averageLaneDensities": job["averageLaneDensities"],
                "peakLaneDensities": job["peakLaneDensities"],
                "averageDensityPercent": job["averageDensityPercent"],
                "peakDensityPercent": job["peakDensityPercent"],
                "currentVisibleVehicles": job["currentVisibleVehicles"],
                "laneCapacity": job["laneCapacity"],
            },
            detected_counts=job["counts"],
            confidence_avg=job["confidenceAvg"],
        )
        db.add(detection)
        db.commit()
    finally:
        db.close()


def process_video(job_id: str) -> None:
    with JOBS_LOCK:
        job = JOBS[job_id]

    job["_stopEvent"].clear()
    job["_pauseEvent"].set()
    job["status"] = "processing"
    job["error"] = None
    job["updatedAt"] = ist_iso()

    cap = cv2.VideoCapture(job["inputPath"])
    if not cap.isOpened():
        job["status"] = "error"
        job["error"] = "The uploaded video could not be opened."
        job["updatedAt"] = ist_iso()
        return

    source_width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    source_height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    scale = min(1.0, 1920.0 / max(1, source_width), 1080.0 / max(1, source_height))
    width = max(1, int(source_width * scale))
    height = max(1, int(source_height * scale))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    job["totalFrames"] = total_frames
    job["fps"] = round(fps, 1)

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(job["processedPath"], fourcc, fps, (width, height))
    if not writer.isOpened():
        cap.release()
        job["status"] = "error"
        job["error"] = "Processed video output could not be initialized."
        job["updatedAt"] = ist_iso()
        return

    try:
        from ultralytics import YOLO

        weight_path = WEIGHTS_DIR / "yolov8n.pt"
        model = YOLO(str(weight_path) if weight_path.exists() else "yolov8n.pt")
        tracked_ids = set()
        track_class_scores: dict[int, dict[str, float]] = {}
        confidences = []
        lane_average_sums = [0.0 for _ in range(job["laneCount"])]
        lane_peak = [0 for _ in range(job["laneCount"])]
        lane_frames = [0 for _ in range(job["laneCount"])]
        frame_number = 0

        while True:
            if job["_stopEvent"].is_set():
                job["status"] = "stopped"
                break

            job["_pauseEvent"].wait()
            ok, frame = cap.read()
            if not ok:
                break

            frame_number += 1
            if (width, height) != (source_width, source_height):
                frame = cv2.resize(frame, (width, height), interpolation=cv2.INTER_AREA)

            lane_current_ids = [set() for _ in range(job["laneCount"])]
            draw_lane_boundaries(frame, width, height, job["direction"], job["laneRegions"])

            results = model.track(
                frame,
                persist=True,
                tracker="bytetrack.yaml",
                classes=[1, 2, 3, 5, 7],
                conf=0.25,
                iou=0.45,
                device="cpu",
                verbose=False,
            )
            for result in results:
                boxes = result.boxes
                if boxes is None:
                    continue
                for box in boxes:
                    cls_id = int(box.cls.item()) if box.cls is not None else -1
                    label = VEHICLE_CLASSES.get(cls_id)
                    if not label:
                        continue
                    xyxy = box.xyxy[0].cpu().numpy()
                    x1, y1, x2, y2 = map(float, xyxy)
                    bottom_x = (x1 + x2) / 2
                    bottom_y = y2
                    confidence = float(box.conf.item()) if box.conf is not None else 0.0
                    track_id = int(box.id.item()) if box.id is not None else None
                    if track_id is None:
                        continue

                    tracked_ids.add(track_id)
                    scores = track_class_scores.setdefault(track_id, {})
                    count_key = {
                        "bicycle": "bicycles",
                        "car": "cars",
                        "motorcycle": "motorcycles",
                        "bus": "buses",
                        "truck": "trucks",
                    }[label]
                    scores[count_key] = scores.get(count_key, 0.0) + confidence
                    lane = lane_index(bottom_x, bottom_y, width, height, job["direction"], job["laneRegions"])
                    lane_current_ids[lane].add(track_id)

                    confidences.append(confidence)
                    color = (112, 216, 207)
                    cv2.rectangle(frame, (int(x1), int(y1)), (int(x2), int(y2)), color, 2)
                    caption = f"{label} ID {track_id} {confidence:.2f}"
                    cv2.putText(frame, caption, (int(x1), max(20, int(y1) - 7)), cv2.FONT_HERSHEY_SIMPLEX, 0.55, color, 2, cv2.LINE_AA)

            lane_densities = []
            for lane_number, lane_ids in enumerate(lane_current_ids):
                current_count = len(lane_ids)
                density = max(0, min(100, round((current_count / job["laneCapacity"]) * 100)))
                lane_average_sums[lane_number] += density
                lane_frames[lane_number] += 1
                lane_peak[lane_number] = max(lane_peak[lane_number], density)
                lane_densities.append({
                    "lane": lane_number + 1,
                    "vehicleCount": current_count,
                    "densityPercent": density,
                })

            average_lane_densities = [
                {
                    "lane": lane_number + 1,
                    "averageDensityPercent": round(lane_average_sums[lane_number] / max(1, lane_frames[lane_number]), 1),
                }
                for lane_number in range(job["laneCount"])
            ]
            peak_lane_densities = [
                {"lane": lane_number + 1, "peakDensityPercent": lane_peak[lane_number]}
                for lane_number in range(job["laneCount"])
            ]

            unique_counts = dict(CLASS_COUNTS)
            for scores in track_class_scores.values():
                if scores:
                    final_key = max(scores, key=scores.get)
                    unique_counts[final_key] += 1

            if sum(unique_counts.values()) != len(tracked_ids):
                counted = sum(unique_counts.values())
                if len(tracked_ids) > counted:
                    unique_counts["cars"] += len(tracked_ids) - counted

            job["counts"] = unique_counts
            job["totalCount"] = len(tracked_ids)
            job["currentVisibleVehicles"] = sum(len(lane_ids) for lane_ids in lane_current_ids)
            job["trackedIds"] = sorted(tracked_ids)
            job["laneDensities"] = lane_densities
            job["averageLaneDensities"] = average_lane_densities
            job["peakLaneDensities"] = peak_lane_densities
            job["densityPercent"] = round(sum(item["densityPercent"] for item in lane_densities) / max(1, len(lane_densities)))
            job["averageDensityPercent"] = round(sum(item["averageDensityPercent"] for item in average_lane_densities) / max(1, len(average_lane_densities)), 1)
            job["peakDensityPercent"] = max((item["peakDensityPercent"] for item in peak_lane_densities), default=0)
            job["confidenceAvg"] = round(sum(confidences[-500:]) / max(1, len(confidences[-500:])), 3)
            job["processedFrames"] = frame_number
            job["progress"] = round((frame_number / total_frames) * 100) if total_frames else 0
            job["updatedAt"] = ist_iso()

            ok_live, encoded = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 82])
            if ok_live:
                job["_liveFrame"] = encoded.tobytes()

            writer.write(frame)
            time.sleep(0.001)

        writer.release()
        cap.release()

        if not job["_stopEvent"].is_set():
            job["status"] = "completed"
            job["progress"] = 100

        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg:
            temporary_path = job["processedPath"] + ".h264.mp4"
            try:
                subprocess.run(
                    [
                        ffmpeg,
                        "-y",
                        "-i",
                        job["processedPath"],
                        "-an",
                        "-c:v",
                        "libx264",
                        "-pix_fmt",
                        "yuv420p",
                        "-movflags",
                        "+faststart",
                        temporary_path,
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                    timeout=300,
                )
                if Path(temporary_path).exists() and Path(temporary_path).stat().st_size > 0:
                    Path(temporary_path).replace(job["processedPath"])
            except (subprocess.SubprocessError, OSError):
                pass
        job["updatedAt"] = ist_iso()
        store_summary(job)
    except Exception as exc:
        writer.release()
        cap.release()
        job["status"] = "error"
        job["error"] = str(exc)
        job["updatedAt"] = ist_iso()


def start_job(job_id: str) -> dict | None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return None
        if job["status"] == "processing":
            return public_job(job)
        job["_trackedTypeIds"] = {"cars": set(), "motorcycles": set(), "buses": set(), "trucks": set(), "bicycles": set()}
        job["_stopEvent"].clear()
        job["_pauseEvent"].set()
        job["_thread"] = threading.Thread(target=process_video, args=(job_id,), daemon=True)
        job["_thread"].start()
        return public_job(job)


def pause_job(job_id: str) -> dict | None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return None
        job["_pauseEvent"].clear()
        if job["status"] == "processing":
            job["status"] = "paused"
        job["updatedAt"] = ist_iso()
        return public_job(job)


def resume_job(job_id: str) -> dict | None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return None
        job["_pauseEvent"].set()
        if job["status"] == "paused":
            job["status"] = "processing"
        job["updatedAt"] = ist_iso()
        return public_job(job)


def stop_job(job_id: str) -> dict | None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return None
        job["_pauseEvent"].set()
        job["_stopEvent"].set()
        job["status"] = "stopping"
        job["updatedAt"] = ist_iso()
        return public_job(job)
