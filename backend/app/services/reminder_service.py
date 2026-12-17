"""Backend reminder scheduler.

Rather than scheduling one timer per reminder (fragile across restarts), a
lightweight sweep runs every 30 seconds, finds reminders that are now due and
still pending, and dispatches a web-push notification for each. This design
survives process restarts and naturally recovers reminders that came due while
the server was down (within a grace window).
"""

import logging
from datetime import timedelta

from apscheduler.schedulers.background import BackgroundScheduler

from app.database import SessionLocal
from app.models import Reminder, Meeting, PushSubscription
from app.utils.datetime_utils import utcnow, to_utc, friendly_local
from app.services import notification_service

log = logging.getLogger("noteflow.reminders")

# Don't fire reminders that are more than this far past due (avoid a backlog
# storm after a long downtime).
GRACE = timedelta(hours=6)

_scheduler: BackgroundScheduler | None = None


def _dispatch(reminder: Reminder, db) -> None:
    meeting = db.get(Meeting, reminder.meeting_id)
    if meeting is None or meeting.status == "cancelled":
        reminder.status = "cancelled"
        return

    start_local = to_utc(meeting.start_time)
    when = friendly_local(start_local, meeting.timezone or "UTC")
    payload = {
        "title": f"Upcoming: {meeting.title}",
        "body": f"{reminder.offset_label or 'Reminder'} — starts {when}",
        "data": {"meetingId": meeting.id, "url": "/meetings"},
    }

    subs = (
        db.query(PushSubscription)
        .filter(PushSubscription.device_id == reminder.device_id)
        .all()
    )

    any_failure = False
    for sub in subs:
        import json

        try:
            info = json.loads(sub.subscription_json)
        except json.JSONDecodeError:
            db.delete(sub)
            continue
        ok, status = notification_service.send_push(info, payload)
        if not ok and status in (404, 410):
            db.delete(sub)  # subscription expired
        elif not ok:
            any_failure = True

    reminder.status = "failed" if (any_failure and subs) else "sent"
    reminder.sent_at = utcnow()
    log.info("Reminder %s -> %s (%d subs)", reminder.id, reminder.status, len(subs))


def sweep() -> None:
    db = SessionLocal()
    try:
        now = utcnow()
        due = (
            db.query(Reminder)
            .filter(
                Reminder.status == "pending",
                Reminder.reminder_time <= now,
                Reminder.reminder_time >= now - GRACE,
            )
            .all()
        )
        # Expire anything older than the grace window so it won't fire late.
        stale = (
            db.query(Reminder)
            .filter(
                Reminder.status == "pending",
                Reminder.reminder_time < now - GRACE,
            )
            .all()
        )
        for r in stale:
            r.status = "failed"
        for r in due:
            _dispatch(r, db)
        if due or stale:
            db.commit()
    except Exception as exc:  # pragma: no cover
        log.exception("Reminder sweep failed: %s", exc)
        db.rollback()
    finally:
        db.close()


def start() -> None:
    global _scheduler
    if _scheduler is not None:
        return
    _scheduler = BackgroundScheduler(timezone="UTC")
    _scheduler.add_job(sweep, "interval", seconds=30, id="reminder_sweep",
                       max_instances=1, coalesce=True)
    _scheduler.start()
    log.info("Reminder scheduler started (sweep every 30s).")


def shutdown() -> None:
    global _scheduler
    if _scheduler is not None:
        _scheduler.shutdown(wait=False)
        _scheduler = None
