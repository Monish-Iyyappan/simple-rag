import re
import time
import requests

from cache import LruCache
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

embedding_cache = LruCache(max_size=500, ttl_seconds=0)
retrieval_cache = LruCache(max_size=200, ttl_seconds=300)

def chunk(text: str, size: int = 300, overlap: int = 50) -> list[str]:
    text = re.sub(r"\s+", " ", text).strip()
    sentences = re.split(r"(?<=[.!?]) ", text)
    result, current, last = [], "", ""
    for s in sentences:
        # Fallback for PDF bullet points or headings > size with no periods
        if len(s) > size:
            if current:
                result.append(current)
                current, last = "", ""
            step = max(1, size - overlap)
            for start in range(0, len(s), step):
                piece = s[start : start + size]
                result.append(piece)
                if start + size >= len(s):
                    break
            continue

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

def get_embedding(text: str, key: str) -> list[float]:
    cache_key = text.strip()
    cached = embedding_cache.get(cache_key)
    if cached is not None:
        return list(cached)

    vector = tuple(embed(text, key))
    embedding_cache.put(cache_key, vector)
    return list(vector)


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
    retrieval_cache.clear()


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

    retrieval_cache.clear()

def list_documents(db, user_id: str) -> list[dict]:
    """Lists unique document filenames visible to user_id."""
    pipeline = [
        {"$match": {"userId": user_id}},
        {"$group": {"_id": "$source", "ownerId": {"$first": "$ownerId"}}},
        {"$sort": {"_id": 1}},
    ]
    docs = []
    for d in db["chunks"].aggregate(pipeline):
        source = d.get("_id")
        if source:
            owner_id = d.get("ownerId")
            is_owner = (owner_id is None) or (owner_id == user_id)
            docs.append({"source": source, "isOwner": is_owner})
    return docs

def ingest_text(db, source: str, text: str, user_id: str, key: str) -> int:
    chunks = db["chunks"]
    pieces = chunk(text)
    delete_by_document(chunks, source, user_id)

    for i, piece in enumerate(pieces):
        chunks.insert_one({
            "text": piece,
            "embedding": get_embedding(piece, key),
            "source": source,
            "chunkIndex": i,
            "ownerId": user_id,
            "userId": [user_id],
        })
        time.sleep(0.3)
    retrieval_cache.clear()
    return len(pieces)


def vector_search(chunks, question: str, key: str, k: int = 3, user_id: str | None = None):
    pipeline = [
        {"$vectorSearch": {
            "index": INDEX_NAME,
            "path": "embedding",
            "queryVector": get_embedding(question, key),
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

    cache_key = f"{user_id}|{search_mode}|{question.strip().lower()}"
    sources = retrieval_cache.get(cache_key)

    if sources is None:
        hits = (
            hybrid_search(chunks, question, key, 3, user_id)
            if search_mode == "hybrid"
            else vector_search(chunks, question, key, 3, user_id)
        )
        sources = tuple(h["text"] for h in hits)
        if sources:
            retrieval_cache.put(cache_key, sources)
        print(f"Cache MISS ({search_mode}) for user {user_id}, calling Gemini now")
    else:
        print(f"Cache HIT ({search_mode}) for user {user_id}, skipped embed + DB")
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
    return sanitize_answer(raw_text), list(sources)