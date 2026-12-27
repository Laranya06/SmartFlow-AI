def normalize_detections(detections: list[dict]) -> dict:
    counts = {
        "cars": 0,
        "motorcycles": 0,
        "scooters": 0,
        "autoRickshaws": 0,
        "eRickshaws": 0,
        "buses": 0,
        "ambulances": 0,
        "trucks": 0,
        "bicycles": 0,
    }
    mapping = {
        "car": "cars",
        "motorcycle": "motorcycles",
        "scooter": "scooters",
        "auto-rickshaw": "autoRickshaws",
        "e-rickshaw": "eRickshaws",
        "bus": "buses",
        "ambulance": "ambulances",
        "truck": "trucks",
        "bicycle": "bicycles",
    }
    for item in detections:
        key = mapping.get(str(item.get("vehicleType", "")).lower())
        if key:
            counts[key] += 1
    return counts
