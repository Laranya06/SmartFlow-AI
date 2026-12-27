from datetime import datetime
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import CitizenReport, RewardTransaction, User
from ..schemas import ReportRequest
from ..utils.auth import get_current_user, require_roles
from ..utils.timezone import ist_iso


router = APIRouter(prefix="/api/reports", tags=["Citizen Reports"])


@router.get("")
def reports(cityId: str = "lucknow", db: Session = Depends(get_db)):
    rows = db.query(CitizenReport).filter(CitizenReport.city_id == cityId).order_by(CitizenReport.created_at.desc()).all()
    return [{
        "id": row.id,
        "cityId": row.city_id,
        "name": row.reporter_name or "Citizen",
        "type": row.report_type,
        "location": row.location,
        "details": row.details,
        "status": row.status,
        "verification": row.verification,
        "xpAwarded": row.xp_awarded,
        "createdAt": ist_iso(row.created_at),
    } for row in rows]


@router.post("")
def submit_report(payload: ReportRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    report = CitizenReport(
        id=f"report-{uuid4().hex[:8]}",
        city_id=payload.cityId,
        user_id=user.id,
        reporter_name=payload.reporterName or user.name,
        report_type=payload.type,
        location=payload.location,
        details=payload.details,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return {"id": report.id, "cityId": report.city_id, "status": "In review", "verification": "pending", "xpAwarded": 0, "createdAt": ist_iso(report.created_at)}


@router.patch("/{report_id}/verification")
def verify_report(report_id: str, verification: str, db: Session = Depends(get_db), admin: User = Depends(require_roles("ADMINISTRATOR"))):
    if verification not in {"verified", "rejected"}:
        raise HTTPException(status_code=400, detail="Verification must be verified or rejected")
    report = db.query(CitizenReport).filter(CitizenReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    report.verification = verification
    report.status = "Verified" if verification == "verified" else "Rejected"
    if verification == "verified" and not report.xp_awarded:
        report.xp_awarded = 50
        if report.user:
            report.user.xp = (report.user.xp or 0) + 50
            db.add(RewardTransaction(user_id=report.user_id, points=50, reason="Verified citizen report", reference_id=report.id))
    db.commit()
    return {"id": report.id, "status": report.status, "verification": report.verification, "xpAwarded": report.xp_awarded}
