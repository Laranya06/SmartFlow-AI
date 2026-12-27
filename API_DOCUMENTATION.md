# SmartFlow AI API Documentation

The frontend is backend-ready but currently uses mock data. Set `VITE_USE_MOCK_DATA=false` and configure `VITE_API_BASE_URL` to use these endpoints.

All timestamps use ISO-8601 unless stated otherwise. Distances are kilometres, speeds are kilometres per hour, temperatures are Celsius, and response time labels use Indian Standard Time in the UI.

## Shared response conventions

- Successful `GET` and mutating requests return `2xx` with JSON.
- Use `4xx` for validation or not-found errors.
- Use `5xx` for backend failures.
- Error body:

```json
{
  "message": "Human-readable error",
  "code": "VALIDATION_ERROR",
  "details": {}
}
```

## 1. Authentication

### `POST /api/auth/register`
Creates a citizen account. The request fields are `name`, `email`, and `password`; passwords must contain 8–128 characters. Email addresses are normalized to lowercase, and `@smartflow.example` addresses are accepted.

```json
{
  "name": "New Citizen",
  "email": "citizen@example.com",
  "password": "<chosen password>"
}
```

Returns an access token and the created user. A duplicate email returns `409`.

### `POST /api/auth/login`
Accepts `email` and `password` and returns an access token and user profile. Invalid credentials return `401`.

### `GET /api/auth/me`
Returns the authenticated user's profile. Send the login or registration token as `Authorization: Bearer <access_token>`; the frontend stores this token locally and restores the profile on page load.

The demo traffic operator account uses `operator@smartflow.example`.

## 2. Traffic management

### `GET /api/cities`
Returns supported city catalogue.

```json
{
  "cities": [
    { "id": "lucknow", "name": "Lucknow", "state": "Uttar Pradesh" }
  ]
}
```

### `GET /api/cities/{cityId}`
Returns city configuration, intersections, road segments and demonstration metadata.

### `GET /api/traffic/network/{cityId}`
Returns current road-network state.

Example:

```json
{
  "cityId": "lucknow",
  "roads": [
    {
      "id": "BE",
      "from": "B",
      "to": "E",
      "roadName": "Shaheed Path Link",
      "distanceKm": 3.2,
      "lanes": 2,
      "capacity": 20,
      "currentVehicles": 11,
      "densityPercent": 55,
      "averageSpeedKph": 30,
      "available": true,
      "closed": false,
      "accident": false,
      "waterlogging": false
    }
  ]
}
```

### `GET /api/traffic/state/{cityId}`
Returns intersections and road-network state.

### `POST /api/traffic/roads/{roadId}/actions`
Applies a road action.

Request:

```json
{
  "cityId": "lucknow",
  "action": "close",
  "reason": "Construction work",
  "closureMode": "indefinite",
  "direction": "B>E",
  "durationMinutes": 5
}
```

Supported actions: `increase_traffic`, `decrease_traffic`, `close`, `reopen`, `close_direction`, `block_lane`, `set_accident`, `set_construction`, `set_waterlogging`, `clear_incident`.

Example response:

```json
{
  "accepted": true,
  "cityId": "lucknow",
  "roadId": "BE",
  "action": "close",
  "roadStatus": "closed"
}
```

## 3. Ambulance priority

### `GET /api/ambulance/priority/{cityId}`
Returns active ambulance priority status.

### `POST /api/ambulance/priority`
Requests ambulance priority.

```json
{
  "cityId": "lucknow",
  "vehicleId": "AMB-04",
  "originNode": "A",
  "destinationNode": "F",
  "direction": "West",
  "speedKph": 48,
  "routeEdges": ["AB", "BE", "EF"]
}
```

Example response:

```json
{
  "accepted": true,
  "requestId": "amb-04-20261226",
  "status": "queued",
  "clearanceRequired": true
}
```

### `POST /api/ambulance/priority/{requestId}/clear`

```json
{ "cityId": "lucknow" }
```

## 4. Route planning

### `POST /api/routes/plan`

```json
{
  "cityId": "lucknow",
  "origin": "Hazratganj",
  "destination": "Indira Nagar",
  "preference": "Fastest arrival",
  "avoidTolls": false
}
```

Example response:

```json
{
  "routes": [
    {
      "nodes": ["A", "B", "E", "F"],
      "edges": ["AB", "BE", "EF"],
      "distanceKm": 8.6,
      "minutes": 14.2,
      "closedRoadExcluded": true
    }
  ]
}
```

## 5. Weather information

### `GET /api/weather/{cityId}`

```json
{
  "cityId": "lucknow",
  "cityName": "Lucknow",
  "temperatureC": 18,
  "condition": "Winter fog",
  "advisory": "Visibility reduced",
  "live": true,
  "observedAt": "2026-12-26T17:47:09+05:30"
}
```

### `GET /api/weather/{cityId}/warnings`

## 6. Citizen reports

### `GET /api/reports?cityId={cityId}`
Returns report feed.

### `POST /api/reports`

```json
{
  "cityId": "lucknow",
  "type": "Road obstruction",
  "location": "Hazratganj",
  "details": "Large pothole in the left lane",
  "reporterName": "Aarav Sharma"
}
```

Example response:

```json
{
  "id": "report-1042",
  "status": "In review",
  "verification": "pending",
  "xpAwarded": 0,
  "createdAt": "2026-12-26T17:47:09+05:30"
}
```

## 7. Leaderboard

### `GET /api/leaderboard/{cityId}?period=This%20week`

```json
{
  "cityId": "lucknow",
  "period": "This week",
  "rankings": [
    {
      "name": "Lucknow Mobility Team",
      "role": "City operations team",
      "reports": 184,
      "points": 4280,
      "badge": "gold"
    }
  ]
}
```

## 8. Voice assistant

### `POST /api/voice/query`

```json
{
  "cityId": "lucknow",
  "language": "en",
  "question": "What is the North signal countdown?",
  "simulationState": {
    "activeDirection": "North",
    "remainingTime": 22,
    "signalPhase": "green"
  }
}
```

Example:

```json
{
  "answer": "The North signal at Hazratganj is green with 22 seconds remaining.",
  "language": "en",
  "voiceLocale": "en-IN"
}
```

### `GET /api/voice/status`

## 9. Vehicle detection

### `GET /api/detections/latest/{cityId}`

```json
{
  "cityId": "lucknow",
  "cameraId": "CAM-HZ-01",
  "detectedVehicles": {
    "cars": 34,
    "motorcycles": 27,
    "scooters": 16,
    "autoRickshaws": 12,
    "eRickshaws": 8,
    "buses": 4,
    "ambulances": 1
  },
  "timestamp": "2026-12-26T17:47:09+05:30",
  "live": true
}
```

### `POST /api/detections`

```json
{
  "cityId": "lucknow",
  "cameraId": "CAM-HZ-01",
  "frameUrl": "/uploads/frame-1042.jpg",
  "model": "YOLOv8n",
  "detections": [
    {
      "vehicleType": "motorcycle",
      "confidence": 0.91,
      "boundingBox": { "x": 120, "y": 80, "width": 45, "height": 38 }
    }
  ]
}
```

## 10. AI camera monitoring

### `POST /api/detections/camera/upload`

Multipart form fields:

- `file`: MP4 traffic video
- `cityId`: city identifier, for example `lucknow`
- `direction`: `North`, `South`, `East`, or `West`
- `laneCount`: number of lanes to analyze

The response contains a `jobId` and job status.

### Camera job controls

- `GET /api/detections/camera/jobs`
- `GET /api/detections/camera/jobs/{jobId}`
- `POST /api/detections/camera/jobs/{jobId}/start`
- `POST /api/detections/camera/jobs/{jobId}/pause`
- `POST /api/detections/camera/jobs/{jobId}/resume`
- `POST /api/detections/camera/jobs/{jobId}/stop`
- `GET /api/detections/camera/jobs/{jobId}/video`

Processing uses YOLOv8n on CPU and Ultralytics ByteTrack tracking. Completed summaries are stored in the `vehicle_detections` database table.
