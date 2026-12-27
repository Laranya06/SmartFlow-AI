def create_notification(title: str, message: str, category: str = "traffic") -> dict:
    return {"title": title, "message": message, "category": category, "read": False}
