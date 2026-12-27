def summarize_tracks(detections: list[dict]) -> list[dict]:
    """Assign a stable demonstration track identifier to detection boxes."""
    tracks = []
    for index, detection in enumerate(detections, start=1):
        tracks.append({**detection, "trackId": index})
    return tracks
