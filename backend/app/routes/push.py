import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_device_id
from app.models import PushSubscription
from app.schemas.push import PushSubscriptionIn, PushUnsubscribeIn, VapidKeyOut
from app.services import notification_service

router = APIRouter(prefix="/push", tags=["Push"])


@router.get("/public-key", response_model=VapidKeyOut)
def public_key():
    key = notification_service.get_public_key()
    if not key:
        raise HTTPException(status_code=503, detail="Push notifications are not configured.")
    return VapidKeyOut(publicKey=key)


@router.post("/subscribe", status_code=201)
def subscribe(
    body: PushSubscriptionIn,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    existing = (
        db.query(PushSubscription)
        .filter(PushSubscription.endpoint == body.endpoint)
        .first()
    )
    payload = json.dumps({"endpoint": body.endpoint, "keys": body.keys})
    if existing:
        existing.device_id = device_id
        existing.subscription_json = payload
    else:
        db.add(
            PushSubscription(
                device_id=device_id,
                endpoint=body.endpoint,
                subscription_json=payload,
            )
        )
    db.commit()
    return {"success": True}


@router.post("/unsubscribe", status_code=200)
def unsubscribe(
    body: PushUnsubscribeIn,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    (
        db.query(PushSubscription)
        .filter(
            PushSubscription.endpoint == body.endpoint,
            PushSubscription.device_id == device_id,
        )
        .delete()
    )
    db.commit()
    return {"success": True}


@router.post("/test")
def send_test(db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    if not notification_service.is_available():
        raise HTTPException(status_code=503, detail="Push notifications are not configured.")
    subs = (
        db.query(PushSubscription)
        .filter(PushSubscription.device_id == device_id)
        .all()
    )
    if not subs:
        raise HTTPException(status_code=404, detail="No push subscription registered on this device.")

    payload = {
        "title": "NoteFlow test notification",
        "body": "Push notifications are working on this device. 🎉",
        "data": {"url": "/"},
    }
    sent = 0
    for sub in subs:
        info = json.loads(sub.subscription_json)
        ok, status = notification_service.send_push(info, payload)
        if ok:
            sent += 1
        elif status in (404, 410):
            db.delete(sub)
    db.commit()
    return {"success": True, "sent": sent}
