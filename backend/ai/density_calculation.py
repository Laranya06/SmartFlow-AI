def calculate_density(vehicle_count: int, capacity: int) -> int:
    if capacity <= 0:
        return 100
    return max(0, min(100, round(vehicle_count / capacity * 100)))
