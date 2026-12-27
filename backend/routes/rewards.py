from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AchievementBadge, RewardTransaction, User, UserAchievement
from ..utils.auth import get_current_user, require_roles


router = APIRouter(tags=["Rewards"])


@router.get("/api/leaderboard/{city_id}")
def leaderboard(city_id: str, period: str = "This week", db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.xp.desc()).limit(10).all()
    rankings = [{
        "name": user.name,
        "role": {"ADMINISTRATOR": "City administrator", "TRAFFIC_OPERATOR": "City operations team", "CITIZEN": "Community contributor"}[user.role],
        "reports": db.query(RewardTransaction).filter(RewardTransaction.user_id == user.id).count(),
        "points": user.xp or 0,
        "badge": "gold" if index == 0 else "silver" if index == 1 else "bronze" if index == 2 else "",
    } for index, user in enumerate(users)]
    return {"cityId": city_id, "period": period, "rankings": rankings}


@router.get("/api/rewards/me")
def my_rewards(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user:
        return {"points": 0, "transactions": [], "achievements": []}
    transactions = db.query(RewardTransaction).filter(RewardTransaction.user_id == user.id).order_by(RewardTransaction.created_at.desc()).all()
    achievements = db.query(UserAchievement).filter(UserAchievement.user_id == user.id).all()
    return {
        "points": user.xp or 0,
        "transactions": [{"points": row.points, "reason": row.reason, "referenceId": row.reference_id, "createdAt": row.created_at.isoformat()} for row in transactions],
        "achievements": [{"id": row.badge_id, "earnedAt": row.earned_at.isoformat()} for row in achievements],
    }
