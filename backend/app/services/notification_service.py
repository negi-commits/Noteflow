"""Web Push notifications via VAPID.

VAPID keys are generated once and stored in backend/vapid_private.pem so that
push subscriptions stay valid across restarts. The public application-server
key is exposed to the browser so it can subscribe.
"""

import base64
import json
import logging
from pathlib import Path

from app.config import settings, BACKEND_DIR

log = logging.getLogger("noteflow.push")

PRIVATE_KEY_PATH = BACKEND_DIR / "vapid_private.pem"

_public_key: str | None = None
_available = False

try:
    from py_vapid import Vapid01 as Vapid
    from pywebpush import webpush, WebPushException
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

    _PUSH_IMPORTS_OK = True
except Exception as exc:  # pragma: no cover
    log.warning("Web push libraries unavailable: %s", exc)
    _PUSH_IMPORTS_OK = False


def _derive_public_key(vapid: "Vapid") -> str:
    raw = vapid.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _key_from_env() -> bytes | None:
    """Return PEM bytes from VAPID_PRIVATE_KEY (PEM text or base64 PEM), if set."""
    raw = (settings.vapid_private_key or "").strip()
    if not raw:
        return None
    if "BEGIN" in raw:
        # Env vars often carry literal "\n" instead of real newlines.
        return raw.replace("\\n", "\n").encode("ascii") + b"\n"
    return base64.b64decode(raw)


def init_push() -> None:
    """Load or create VAPID keys. Safe to call on startup."""
    global _public_key, _available
    if not _PUSH_IMPORTS_OK:
        _available = False
        return
    try:
        env_pem = _key_from_env()
        if env_pem:
            # Materialise the env key to the path pywebpush signs with.
            PRIVATE_KEY_PATH.write_bytes(env_pem)
            log.info("Loaded VAPID key from VAPID_PRIVATE_KEY")
        if PRIVATE_KEY_PATH.exists():
            vapid = Vapid.from_file(str(PRIVATE_KEY_PATH))
        else:
            vapid = Vapid()
            vapid.generate_keys()
            vapid.save_key(str(PRIVATE_KEY_PATH))
            log.info("Generated new VAPID keypair at %s", PRIVATE_KEY_PATH)
        _public_key = _derive_public_key(vapid)
        _available = True
    except Exception as exc:  # pragma: no cover
        log.exception("Failed to initialise VAPID keys: %s", exc)
        _available = False


def is_available() -> bool:
    return _available


def get_public_key() -> str | None:
    return _public_key


def send_push(subscription_info: dict, payload: dict) -> tuple[bool, int | None]:
    """Send a push message. Returns (ok, status_code).

    status_code 404/410 means the subscription is gone and should be deleted.
    """
    if not _available:
        return False, None
    try:
        webpush(
            subscription_info=subscription_info,
            data=json.dumps(payload),
            vapid_private_key=str(PRIVATE_KEY_PATH),
            vapid_claims={"sub": settings.vapid_subject},
            timeout=10,
        )
        return True, 200
    except WebPushException as exc:  # pragma: no cover
        status = exc.response.status_code if exc.response is not None else None
        log.warning("Push failed (status=%s): %s", status, exc)
        return False, status
    except Exception as exc:  # pragma: no cover
        log.warning("Push error: %s", exc)
        return False, None
