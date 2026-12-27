def award_points(current: int, points: int) -> int:
    return max(0, (current or 0) + points)
