import re
import time
import requests

from auth import AppError
from security import (
    build_user_content,
    get_system_instruction,
    sanitize_answer,
    sanitize_context,
    validate_question,
)

BASE = "https://generativelanguage.googleapis.com/v1beta/models/"
EMBED_MODEL = "gemini-embedding-001"
ANSWER_MODEL = "gemini-3.5-flash-lite"
DIMENSIONS = 768
INDEX_NAME = "autoembed_index"


def chunk(text: str, size: int = 300) -> list[str]:
    text = re.sub(r"\s+", " ", text).strip()
    sentences = re.split(r"(?<=[.!?]) ", text)
    result, current, last = [], "", ""
    for s in sentences:
        if current and len(current) + len(s) + 1 > size:
            result.append(current)
            current = last
        current = (current + " " + s) if current else s
        last = s
    if current:
        result.append(current)
    return result


def embed(text: str, key: str) -> list[float]:
    r = requests.post(
        BASE + EMBED_MODEL + ":embedContent",
        headers={"x-goog-api-key": key},
        json={
            "content": {"parts": [{"text": text}]},
            "outputDimensionality": DIMENSIONS,
        },
        timeout=30,
    )
    if r.status_code in (400, 401, 403):
        raise AppError("API_KEY_REJECTED", 400)
    if r.status_code != 200:
        raise RuntimeError(f"Gemini embed error {r.status_code}")
    return r.json()["embedding"]["values"]


def delete_by_document(chunks, doc_id: str, user_id: str) -> int:
    """Deletes chunks for a document owned by user_id."""
    result = chunks.delete_many({
        "source": doc_id,
        "$or": [
            {"ownerId": user_id},
            {"ownerId": {"$exists": False}, "userId": user_id},
        ],
    })
    return result.deleted_count


def delete_document(db, doc_id: str, user_id: str):
    deleted = delete_by_document(db["chunks"], doc_id, user_id)
    if deleted == 0:
        raise AppError("Document not found or you are not the owner.", 404)


def allow_user(db, doc_id: str, owner_id: str, target_user: str):
    """Adds another registered user to a document's userId access list (owner only)."""
    if not target_user or not target_user.strip():
        raise AppError("Username to allow cannot be empty.", 400)
    clean_target = target_user.strip()

    if db["users"].find_one({"username": clean_target}) is None:
        raise AppError(f"User '{clean_target}' does not exist.", 400)

    result = db["chunks"].update_many(
        {"source": doc_id, "ownerId": owner_id},
        {"$addToSet": {"userId": clean_target}},
    )
    if result.matched_count == 0:
        raise AppError("Document not found or you are not the owner.", 404)


def ingest_text(db, source: str, text: str, user_id: str, key: str) -> int:
    chunks = db["chunks"]
    pieces = chunk(text)
    delete_by_document(chunks, source, user_id)

    for i, piece in enumerate(pieces):
        chunks.insert_one({
            "text": piece,
            "embedding": embed(piece, key),
            "source": source,
            "chunkIndex": i,
            "ownerId": user_id,
            "userId": [user_id],
        })
        time.sleep(0.3)
    return len(pieces)


def vector_search(chunks, question: str, key: str, k: int = 3, user_id: str | None = None):
    pipeline = [
        {"$vectorSearch": {
            "index": INDEX_NAME,
            "path": "embedding",
            "queryVector": embed(question, key),
            "numCandidates": 50,
            "limit": k,
            "filter": {"userId": user_id},
        }},
        {"$project": {
            "text": 1, "source": 1, "chunkIndex": 1,
            "score": {"$meta": "vectorSearchScore"},
        }},
    ]
    return list(chunks.aggregate(pipeline))


def keyword_search(chunks, question: str, k: int = 10, user_id: str | None = None):
    pipeline = [
        {"$search": {
            "index": "text_index",
            "compound": {
                "must": [{"text": {"query": question, "path": "text"}}],
                "filter": [{"equals": {"path": "userId", "value": user_id}}],
            },
        }},
        {"$limit": k},
        {"$project": {"text": 1, "source": 1, "chunkIndex": 1}},
    ]
    return list(chunks.aggregate(pipeline))


def hybrid_search(chunks, question: str, key: str, k: int = 3, user_id: str | None = None):
    vector_hits = vector_search(chunks, question, key, 10, user_id)
    keyword_hits = keyword_search(chunks, question, 10, user_id)
    scores, docs = {}, {}
    for results in (vector_hits, keyword_hits):
        for rank, d in enumerate(results, start=1):
            docs[d["_id"]] = d
            scores[d["_id"]] = scores.get(d["_id"], 0) + 1 / (60 + rank)
    best = sorted(scores, key=scores.get, reverse=True)[:k]
    return [dict(docs[i], score=scores[i]) for i in best]


def answer(db, question: str, key: str, mode: str = "vector", user_id: str | None = None):
    validate_question(question)
    chunks = db["chunks"]
    search_mode = mode.lower() if mode and mode.strip() else "vector"

    hits = (
        hybrid_search(chunks, question, key, 3, user_id)
        if search_mode == "hybrid"
        else vector_search(chunks, question, key, 3, user_id)
    )

    sources = [h["text"] for h in hits]
    context = "".join(f"- {sanitize_context(t)}\n" for t in sources)
    user_prompt = build_user_content(context, question)

    payload = {
        "system_instruction": {"parts": [{"text": get_system_instruction()}]},
        "contents": [{"parts": [{"text": user_prompt}]}],
    }

    for attempt in range(4):
        r = requests.post(
            BASE + ANSWER_MODEL + ":generateContent",
            headers={"x-goog-api-key": key},
            json=payload,
            timeout=60,
        )
        if r.status_code in (400, 401, 403):
            raise AppError("API_KEY_REJECTED", 400)
        if r.status_code in (429, 503) and attempt < 3:
            time.sleep((attempt + 1) * 5)
            continue
        break

    if r.status_code != 200:
        raise RuntimeError(f"Gemini error {r.status_code}")

    raw_text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
    return sanitize_answer(raw_text), sources