from pydantic import BaseModel


class PushSubscriptionIn(BaseModel):
    # The browser PushSubscription JSON: { endpoint, keys: { p256dh, auth } }
    endpoint: str
    keys: dict


class PushUnsubscribeIn(BaseModel):
    endpoint: str


class VapidKeyOut(BaseModel):
    publicKey: str
