import os
import sys

import io
from pypdf import PdfReader

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

import rag
from auth import AppError, AuthService, RateLimiter, connect_db, require_env

MAX_FILE_SIZE = 5 * 1024 * 1024  # 5MB
MAX_TEXT_LENGTH = 100_000

# Load company credentials from server environment variables
MONGO_URI = require_env("MONGODB_URI")
GEMINI_API_KEY = require_env("GEMINI_API_KEY")
AUTH_SECRET = require_env("AUTH_SECRET")
INVITE_CODE = require_env("INVITE_CODE")

db = connect_db(MONGO_URI)
auth_service = AuthService(db, AUTH_SECRET, INVITE_CODE)
rate_limiter = RateLimiter()

app = FastAPI()

@app.middleware("http")
async def auth_amd_rate_limit_middleware(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)

    path = request.url.path
    client_ip = request.client.host if request.client else "unknown"

    try:
        if path == "/health":
            rate_limiter.check_limit(f"auth:{client_ip}")
            return await call_next(request)

        if path in ("/login", "/register"):
            rate_limiter.check_limit(f"auth:{client_ip}")
            return await call_next(request)

        user_id = auth_service.verify_auth_header(request.headers.get("authorization"))
        rate_limiter.check_limit(user_id)
        request.state.user_id = user_id
        return await call_next(request)

    except AppError as exc:
        return PlainTextResponse(exc.message, status_code=exc.status_code)

# Allow React/Vite frontend origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


class AuthRequest(BaseModel):
    username: str
    password: str
    inviteCode: str | None = None


class AskRequest(BaseModel):
    question: str
    mode: str | None = "vector"


class AllowRequest(BaseModel):
    username: str


@app.exception_handler(AppError)
async def handle_app_error(_request: Request, exc: AppError):
    return PlainTextResponse(exc.message, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_request: Request, _exc: RequestValidationError):
    return PlainTextResponse("Invalid request format. Please check your inputs.", status_code=400)


@app.exception_handler(Exception)
async def handle_unexpected_error(_request: Request, exc: Exception):
    print(f"Unhandled server error: {exc}", file=sys.stderr)
    return PlainTextResponse("Something went wrong on our side. Please try again.", status_code=500)


@app.get("/health")
def health():
    return "RAG API is running"

@app.get("/capabilities")
def capabilities():
    return {"supportsImages" : False}

@app.post("/register")
def register(body: AuthRequest, request: Request):
    client_ip = request.client.host if request.client else "unknown"
    role = auth_service.register(
        body.username,
        body.password,
        body.inviteCode,
        request.headers.get("authorization"),
    )
    return {"message": f"Created {role} account for {body.username}"}


@app.post("/login")
def login(body: AuthRequest, request: Request):
    client_ip = request.client.host if request.client else "unknown"
    token, role = auth_service.login(body.username, body.password)
    return {"token": token, "username": body.username, "role": role}


@app.post("/invites")
def create_invite(request: Request):
    code = auth_service.create_invite(request.state.user_id)
    return {"inviteCode": code}


@app.get("/users")
def list_users(request: Request):
    return auth_service.list_usernames(request.state.user_id)


@app.post("/ingest")
async def ingest(request: Request, file: UploadFile = File(...)):
    user_id = request.state.user_id

    filename = os.path.basename(file.filename or "")
    lower = filename.lower()
    if not filename or not lower.endswith((".txt", ".md", ".pdf")):
        raise AppError("Only .txt, .md, and .pdf files are allowed.", 400)

    # Read up to 2MB + 1 byte so oversized uploads cannot fill memory
    raw_bytes = await file.read(MAX_FILE_SIZE + 1)
    if len(raw_bytes) == 0:
        raise AppError("File cannot be empty.", 400)
    if len(raw_bytes) > MAX_FILE_SIZE:
        raise AppError("File exceeds 5MB limit.", 400)

    if lower.endswith(".pdf"):
        if not raw_bytes.startswith(b"%PDF-"):
            raise AppError("Invalid PDF file.", 400)
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        except Exception:
            raise AppError("Could not read PDF file.", 400)
    else:
        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            raise AppError("File must be valid UTF-8 text.", 400)

    if not text.strip():
        raise AppError("No readable text found in this file.", 400)
    if len(text) > MAX_TEXT_LENGTH:
        raise AppError("Document text is too large (max 100,000 characters).", 400)

    count = rag.ingest_text(db, filename, text, user_id, GEMINI_API_KEY)
    return {"source": filename, "chunksStored": count, "userId": user_id}

@app.post("/ask")
def ask(body: AskRequest, request: Request):
    user_id = request.state.user_id
    ans, sources = rag.answer(
        db,
        body.question,
        GEMINI_API_KEY,
        body.mode or "vector",
        user_id,
    )
    return {"answer": ans, "sources": sources}

@app.get("/documents")
def list_documents(request: Request):
    return rag.list_documents(db, request.state.user_id)

@app.delete("/documents/{doc_id}")
def delete_document(doc_id: str, request: Request):
    user_id = request.state.user_id
    rag.delete_document(db, doc_id, user_id)
    return {"deleted": doc_id, "userId": user_id}


@app.post("/documents/{doc_id}/allow")
def allow_user(doc_id: str, body: AllowRequest, request: Request):
    owner_id = request.state.user_id
    rag.allow_user(db, doc_id, owner_id, body.username)
    return {"document": doc_id, "allowedUser": body.username, "owner": owner_id}


@app.delete("/documents/{doc_id}/allow/{username}")
def revoke_user(doc_id: str, username: str, request: Request):
    owner_id = request.state.user_id
    rag.revoke_user(db, doc_id, owner_id, username)
    return {"document": doc_id, "removedUser": username, "owner": owner_id}