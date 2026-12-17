"""Shared FastAPI dependencies."""

from fastapi import Header, HTTPException


def get_device_id(x_device_id: str | None = Header(default=None)) -> str:
    """Resolve the caller's device identity from the X-Device-Id header.

    This is the data-ownership boundary for the no-auth prototype. The client
    generates a random id once and stores it locally; all of that device's
    rows are scoped to it.
    """
    if not x_device_id or len(x_device_id) < 8:
        raise HTTPException(
            status_code=400,
            detail="Missing or invalid X-Device-Id header.",
        )
    return x_device_id
