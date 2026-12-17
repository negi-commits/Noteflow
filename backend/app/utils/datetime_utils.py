"""Datetime helpers. Everything is normalised to timezone-aware UTC."""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo


def parse_iso(value: str) -> datetime:
    """Parse an ISO-8601 string into a timezone-aware UTC datetime.

    Accepts a trailing 'Z' and offset-aware or naive strings. Naive strings
    are assumed to already be UTC.
    """
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def to_utc(dt: datetime) -> datetime:
    """Coerce any datetime to timezone-aware UTC (naive assumed UTC)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def iso_z(dt: datetime | None) -> str | None:
    """Serialise a datetime as an ISO-8601 UTC string with a 'Z' suffix."""
    if dt is None:
        return None
    return to_utc(dt).isoformat().replace("+00:00", "Z")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def friendly_local(dt: datetime, tz_name: str = "UTC") -> str:
    """Format a datetime in the given IANA timezone, e.g. 'Wed 17 Dec, 4:10 PM'."""
    dt = to_utc(dt)
    try:
        local = dt.astimezone(ZoneInfo(tz_name or "UTC"))
    except Exception:
        local = dt
    hour12 = local.hour % 12 or 12
    ampm = "AM" if local.hour < 12 else "PM"
    return f"{local.strftime('%a %d %b')}, {hour12}:{local.minute:02d} {ampm}"
