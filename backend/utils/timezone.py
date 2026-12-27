from datetime import datetime, timezone, timedelta


IST = timezone(timedelta(hours=5, minutes=30))


def ist_iso(value: datetime | None = None) -> str:
    value = value or datetime.utcnow()
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(IST).isoformat()
