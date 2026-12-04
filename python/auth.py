import base64
import hashlib
import hmac
import os
import re
import secrets
import threading
import time
from collections import deque

from pymongo import MongoClient
from pymongo.errors import ConfigurationError, OperationFailure, ServerSelectionTimeoutError

class AppError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code

def require_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value

def connect_db(mongo_uri: str):
    try:
        client = MongoClient(mongo_uri, serverSelectionTimeoutMS=5000)
        client.admin.command("ping")
        return client["rag_db"]
    except OperationFailure:
        raise AppError("MONGO_AUTH_FAILED", 400)
    except ServerSelectionTimeoutError as e:
        msg = str(e).lower()
        if "auth" in msg or "credential" in msg:
            raise AppError("MONGO_AUTH_FAILED",400)
        raise AppError("MONGO_UNREACHABLE", 502)
    except ConfigurationError:
        raise AppError("INVALID_URI", 400)

class RateLimiter:

    # Keep login/signup brute-force limit tight (10/min), allow 60/min for logged-in actions
    MAX_AUTH_REQUESTS = 10
    MAX_USER_REQUESTS = 60
    WINDOW_SECONDS = 60.0

    def __init__(self):
        self._requests: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check_limit(self, key: str):
        now = time.time()
        limit = self.MAX_AUTH_REQUESTS if key.startswith("auth:") else self.MAX_USER_REQUESTS
        with self._lock:
            timestamps = self._requests.setdefault(key, deque())
            while timestamps and (now - timestamps[0] > self.WINDOW_SECONDS):
                timestamps.popleft()
            if len(timestamps) >= limit:
                raise AppError("Too many requests. Please wait a minute and try again.", 429)
            timestamps.append(now)

class AuthService:

    TOKEN_VALID_SECONDS = 24*60*60
    INVITE_VALID_SECONDS = 24*60*60
    PBKDF2_ITERATIONS = 65_536

    def __init__(self, db, auth_secret: str, invite_code: str):
        if len(auth_secret) < 16:
            raise RuntimeError("AUTH_SECRET must be at least 16 characters long.")
        self.users = db["users"]
        self.invites = db["invites"]
        self.auth_secret = auth_secret.encode("utf-8")
        self.invite_code = invite_code

    def _require_admin(self, username: str):
        caller = self.users.find_one({"username": username})
        if not caller or caller.get("role") != "admin":
            raise AppError("You don't have permission to do this.", 403)

    def create_invite(self, caller_username: str) -> str:
        """Generates a 24-hour one-time invite code (admin only)."""
        self._require_admin(caller_username)
        code = base64.urlsafe_b64encode(secrets.token_bytes(9)).rstrip(b"=").decode("utf-8")
        expires_ms = int((time.time() + self.INVITE_VALID_SECONDS) * 1000)
        self.invites.insert_one({
            "code": code,
            "createdBy": caller_username,
            "used": False,
            "expiresAt": expires_ms,
        })
        return code

    def list_usernames(self, caller_username: str) -> list[str]:
        """Lists registered usernames (excluding caller) for document sharing suggestions."""
        cursor = (
            self.users.find({"username": {"$ne": caller_username}}, {"username": 1, "_id": 0})
            .sort("username", 1)
            .limit(100)
        )
        return [u["username"] for u in cursor if u.get("username")]

    def register(self, username: str, password: str, supplied_invite_code: str | None, auth_header: str | None) -> str:
        has_admin = self.users.count_documents({"role": "admin"}) > 0
        clean_invite = supplied_invite_code.strip() if supplied_invite_code else ""
        using_one_time_invite = False

        if not has_admin:
            if not clean_invite or not hmac.compare_digest(
                self.invite_code.encode("utf-8"), clean_invite.encode("utf-8")
            ):
                raise AppError("You don't have permission to do this.", 403)
            new_role = "admin"
        else:
            if auth_header and auth_header.startswith("Bearer "):
                self._require_admin(self.verify_auth_header(auth_header))
            elif clean_invite:
                now_ms = int(time.time() * 1000)
                invite = self.invites.find_one({
                    "code": clean_invite,
                    "used": False,
                    "expiresAt": {"$gt": now_ms},
                })
                if invite is None:
                    raise AppError("Invalid or expired invite code.", 403)
                using_one_time_invite = True
            else:
                raise AppError("Invite code is required to sign up.", 403)
            new_role = "user"

        if not username or not re.match(r"^[a-zA-Z0-9_-]{2,30}$", username):
            raise AppError("Username must be 2-30 characters (letters, numbers, _ or -).", 400)
        if not password or len(password) < 8:
            raise AppError("Password must be at least 8 characters long.", 400)
        if self.users.find_one({"username": username}) is not None:
            raise AppError("Username is already taken.", 400)

        if using_one_time_invite:
            consumed = self.invites.find_one_and_update(
                {
                    "code": clean_invite,
                    "used": False,
                    "expiresAt": {"$gt": int(time.time() * 1000)},
                },
                {"$set": {"used": True}},
            )
            if consumed is None:
                raise AppError("Invalid or expired invite code.", 403)

        self.users.insert_one({
            "username": username,
            "passwordHash": self._hash_password(password),
            "role": new_role,
            "createdAt": int(time.time() * 1000),
        })
        return new_role

    def login(self, username: str, password: str) -> tuple[str, str]:
        if not username or not password:
            raise AppError("Invalid username or password.", 401)

        user = self.users.find_one({"username": username.strip()})
        if not user or not self._verify_password(password, user.get("passwordHash", "")):
            raise AppError("Invalid username or password.", 401)
        role = user.get("role") or "user"
        return self._create_token(user["username"]), role

    def verify_auth_header(self, auth_header: str | None) -> str:
        if not auth_header or not auth_header.startswith("Bearer "):
            raise AppError("Your session has expired. Please log in again.", 401)
        
        token = auth_header[7:].strip()
        parts = token.split(".")
        if len(parts) != 2:
            raise AppError("Your session has expired. Please log in again.", 401)

        expected_sig = self._sign(parts[0])
        if not hmac.compare_digest(expected_sig.encode("utf-8"), parts[1].encode("utf-8")):
            raise AppError("Your session has expired. Please log in again.", 401)

        try:
            padded = parts[0] + "=" * (-len(parts[0]) % 4)
            payload = base64.urlsafe_b64decode(padded).decode("utf-8")
            username, expires_ms = payload.split("|")
            if int(time.time() * 1000) > int(expires_ms):
                raise AppError("Your session has expired. Please log in again.", 401)
            return username
        except AppError:
            raise
        except Exception:
            raise AppError("Your session has expired. Please log in again.", 401)

    def _hash_password(self, password: str) -> str:
        salt = secrets.token_bytes(16)
        pw_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, self.PBKDF2_ITERATIONS, dklen=32)
        return base64.b64encode(salt).decode() + ":" + base64.b64encode(pw_hash).decode()

    def _verify_password(self, password: str, stored: str) -> bool:
        if ":" not in stored:
            return False
        salt_b64, hash_b64 = stored.split(":", 1)
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, self.PBKDF2_ITERATIONS, dklen=32)
        return hmac.compare_digest(expected, actual)

    def _create_token(self, username: str) -> str:
        expires_ms = int((time.time() + self.TOKEN_VALID_SECONDS) * 1000)
        raw = f"{username}|{expires_ms}".encode("utf-8")
        payload = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("utf-8")
        return payload + "." + self._sign(payload)

    def _sign(self, data: str) -> str:
        sig = hmac.new(self.auth_secret, data.encode("utf-8"), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(sig).rstrip(b"=").decode("utf-8")