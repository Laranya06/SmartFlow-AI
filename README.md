# SmartFlow-AI

## Backend

The FastAPI backend is in `backend/`. Install and run it with:

```powershell
py -m pip install -r backend/requirements.txt
py -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

Swagger UI is available at `http://127.0.0.1:8000/docs`.

Configure `backend/.env` or environment variables using `backend/.env.example`. The SQLite database is initialized and seeded automatically.

## AI camera monitoring

Open **AI cameras** in the frontend. Upload a local `.mp4` traffic video, select North, South, East or West, set the lane count, then use:

- **Start**: begin YOLOv8n + ByteTrack CPU processing
- **Pause**: hold the current frame
- **Resume**: continue processing
- **Stop**: end the job

The processed video appears on the page with vehicle labels, confidence scores and tracking IDs. Counts and lane densities are stored in `vehicle_detections` and the detected North/South/East/West density is synchronized into the adaptive signal simulator.

For CPU processing, the YOLOv8n weight is downloaded automatically on the first camera job. The weight is cached in `backend/weights/`. Install the newest packages with:

```powershell
py -m pip install -r backend/requirements.txt
```

Test one feed first. Upload a short 5–30 second MP4, process it, and verify counts and the processed video before using additional camera directions.