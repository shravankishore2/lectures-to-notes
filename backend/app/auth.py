"""Email + password accounts with stateless JWT bearer tokens.

Passwords are hashed with stdlib scrypt (no native deps). Media URLs can't carry an Authorization header
(<audio src>), so they get a short-lived, job-scoped token in the query string instead.
"""

import base64
import hashlib
import hmac
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select

from . import config
from .db import Job, User, get_session

ALGORITHM = "HS256"
MEDIA_TOKEN_TTL = timedelta(hours=6)
DEVICE_TOKEN_TTL = timedelta(days=180)
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 8

_bearer = HTTPBearer(auto_error=False)
_secret_cache: str | None = None


# ---------------------------------------------------------------- passwords

def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(dk).decode()


DUMMY_HASH = hash_password("x" * 12)


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_b64, dk_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        salt, expected = base64.b64decode(salt_b64), base64.b64decode(dk_b64)
    except ValueError:
        return False
    dk = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=len(expected))
    return hmac.compare_digest(dk, expected)


# ---------------------------------------------------------------- tokens

def _secret() -> str:
    global _secret_cache
    if config.JWT_SECRET:
        return config.JWT_SECRET
    if _secret_cache:
        return _secret_cache
    path = config.DATA_DIR / ".jwt_secret"
    if not path.exists():
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_urlsafe(48))
        path.chmod(0o600)
    _secret_cache = path.read_text().strip()
    return _secret_cache


def create_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": user_id, "typ": "access", "iat": now, "exp": now + timedelta(hours=config.TOKEN_TTL_HOURS)}
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def create_media_token(user_id: str, job_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": user_id, "typ": "media", "job": job_id, "iat": now, "exp": now + MEDIA_TOKEN_TTL}
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def create_device_token(user_id: str) -> str:
    """Proof that this browser has signed in to this account before. It grants nothing except its own guess allowance."""
    now = datetime.now(timezone.utc)
    payload = {"sub": user_id, "typ": "device", "jti": secrets.token_urlsafe(12), "iat": now, "exp": now + DEVICE_TOKEN_TTL}
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def _known_device(token: str | None, email: str) -> str | None:
    if not token:
        return None
    try:
        data = _decode(token, "device")
    except HTTPException:
        return None
    with get_session() as s:
        user = s.get(User, data.get("sub"))
    return data.get("jti") if user and user.email == email else None


def throttle_login(request: Request, email: str, device_token: str | None) -> None:
    """Limit guesses per account, without letting a stranger's wrong guesses lock the owner out of their own browser."""
    email = email.strip().lower()
    if device := _known_device(device_token, email):
        throttle_key(f"login-device:{device}", MAX_ATTEMPTS)
        return
    throttle(request, "login")
    throttle_key(f"login-account:{email}", MAX_ATTEMPTS_PER_ACCOUNT)


def _decode(token: str, typ: str) -> dict:
    try:
        data = jwt.decode(token, _secret(), algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError as e:
        raise HTTPException(status_code=401, detail="Your session has expired. Please sign in again.") from e
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail="Invalid credentials") from e
    if data.get("typ") != typ:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    return data


def verify_media_token(token: str, job_id: str) -> str:
    data = _decode(token, "media")
    if data.get("job") != job_id:
        raise HTTPException(status_code=403, detail="Token is not valid for this lecture")
    return data["sub"]


def check_bearer(header: str | None) -> None:
    """Cheap signature/expiry check for use before the body is read; routes still go through current_user."""
    scheme, _, token = (header or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Sign in to continue")
    _decode(token.strip(), "access")


# ---------------------------------------------------------------- dependencies

def current_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> User:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Sign in to continue", headers={"WWW-Authenticate": "Bearer"})
    data = _decode(creds.credentials, "access")
    with get_session() as s:
        user = s.get(User, data.get("sub"))
    if user is None:
        raise HTTPException(status_code=401, detail="Account no longer exists")
    return user


# ---------------------------------------------------------------- signup / login

def normalise_email(email: str) -> str:
    email = (email or "").strip().lower()
    if not EMAIL_RE.match(email) or len(email) > 255:
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    return email


_signup_lock = threading.Lock()


def signup_open() -> bool:
    if config.ALLOW_SIGNUP == "first":
        with get_session() as s:
            return s.scalar(select(func.count()).select_from(User)) == 0
    return config.ALLOW_SIGNUP in ("1", "true", "yes")


def signup(email: str, password: str) -> User:
    with _signup_lock:  # two simultaneous requests must not both be "first"
        return _signup(email, password)


def _signup(email: str, password: str) -> User:
    if not signup_open():
        raise HTTPException(status_code=403, detail="Sign-ups are closed on this server")
    email = normalise_email(email)
    if len(password or "") < MIN_PASSWORD:
        raise HTTPException(status_code=400, detail=f"Password must be at least {MIN_PASSWORD} characters")
    if len(password) > 256:
        raise HTTPException(status_code=400, detail="Password is too long")
    with get_session() as s:
        if s.scalar(select(User).where(User.email == email)):
            raise HTTPException(status_code=409, detail="An account with that email already exists")
        first_user = s.scalar(select(func.count()).select_from(User)) == 0
        user = User(email=email, password_hash=hash_password(password))
        s.add(user)
        s.flush()
        if first_user:
            # Lectures processed before accounts existed belong to whoever sets the server up.
            for job in s.scalars(select(Job).where(Job.user_id.is_(None))):
                job.user_id = user.id
        s.commit()
        return user


def login(email: str, password: str) -> User:
    email = (email or "").strip().lower()
    with get_session() as s:
        user = s.scalar(select(User).where(User.email == email))
    # Always run a hash so response time doesn't reveal whether the email exists.
    ok = verify_password(password or "", user.password_hash if user else DUMMY_HASH)
    if not user or not ok:
        raise HTTPException(status_code=401, detail="Wrong email or password")
    return user


# ---------------------------------------------------------------- brute-force throttle

_attempts: dict[str, deque] = defaultdict(deque)
WINDOW_SECONDS = 600
MAX_ATTEMPTS = 10
MAX_ATTEMPTS_PER_ACCOUNT = 20  # across all IPs, so switching IP doesn't buy more guesses
_throttle_lock = threading.Lock()


def client_ip(request: Request) -> str:
    if config.TRUSTED_PROXY_HOPS > 0:
        # Each proxy appends the address it saw, so only the last N entries are trustworthy; the rest is client-supplied.
        hops = [h.strip() for h in ",".join(request.headers.getlist("x-forwarded-for")).split(",") if h.strip()]
        if len(hops) >= config.TRUSTED_PROXY_HOPS:
            return hops[-config.TRUSTED_PROXY_HOPS]
    return request.client.host if request.client else "?"


def throttle(request: Request, bucket: str, limit: int = MAX_ATTEMPTS):
    """In-memory sliding window per client IP. Good enough for one process; use a shared store if you scale out."""
    throttle_key(f"{bucket}:{client_ip(request)}", limit)


def throttle_key(key: str, limit: int, window: int = WINDOW_SECONDS, detail: str = "Too many attempts. Try again in a few minutes."):
    """Same window, but for a key the client can't change by switching IP (an account, a user id)."""
    now = time.monotonic()
    with _throttle_lock:
        q = _attempts[key]
        while q and now - q[0] > window:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(status_code=429, detail=detail)
        q.append(now)
