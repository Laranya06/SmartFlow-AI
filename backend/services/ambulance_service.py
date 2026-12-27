def ambulance_status(event) -> dict:
    if not event:
        return {"active": False, "status": "Standby"}
    return {"active": event.status != "cleared", "status": event.status, "route": event.route_edges or []}
