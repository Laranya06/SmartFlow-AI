def schedule_signals(intersections: list[dict]) -> list[dict]:
    return [
        {
            **intersection,
            "state": intersection.get("signal", "red"),
            "countdown": intersection.get("countdown", 0),
        }
        for intersection in intersections
    ]
