def detect_lane_status(frame_shape: tuple | None = None) -> dict:
    """Provide a lightweight lane-status placeholder until a frame is supplied."""
    return {"lanesDetected": 0, "status": "No frame supplied"}
