import os, re, sys, time, requests
from pymongo import MongoClient
from pymongo.errors import OperationFailure, ServerSelectionTimeoutError, ConfigurationError

BASE = "https://generativelanguage.googleapis.com/v1beta/models/"
EMBED_MODEL = "gemini-embedding-001"
ANSWER_MODEL = "gemini-3.5-flash-lite"
DIMENSIONS = 768
INDEX_NAME = "autoembed_index"

# Validates scheme and blocks localhost / private IP ranges (SSRF protection)
def validate_mongo_uri(uri):
    lower = uri.lower()
    if not (lower.startswith("mongodb://") or lower.startswith("mongodb+srv://")):
        print("Error: INVALID_URI", file=sys.stderr)
        sys.exit("INVALID_URI")

    # Reject localhost and loopback
    if any(h in lower for h in ("localhost", "127.0.0.1", "::1", "0.0.0.0")):
        print("Error: INVALID_URI", file=sys.stderr)
        sys.exit("INVALID_URI")

    # Reject private IP ranges
    if re.search(r"\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2[0-9]|3[0-1])\.\d{1,3}\.\d{1,3})\b", lower):
        print("Error: INVALID_URI", file=sys.stderr)
        sys.exit("INVALID_URI")

# Builds client with 5s timeout and pings 'admin' database
def get_mongo_collection(uri):
    validate_mongo_uri(uri)
    try:
        client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        # Immediate ping to test connection and credentials
        client.admin.command("ping")
        return client["rag_db"]["chunks"]
    except OperationFailure:
        print("Error: MONGO_AUTH_FAILED", file=sys.stderr)
        sys.exit("MONGO_AUTH_FAILED")
    except ServerSelectionTimeoutError as e:
        msg = str(e).lower()
        if "auth" in msg or "credential" in msg:
            print("Error: MONGO_AUTH_FAILED", file=sys.stderr)
            sys.exit("MONGO_AUTH_FAILED")
        print("Error: MONGO_UNREACHABLE", file=sys.stderr)
        sys.exit("MONGO_UNREACHABLE")
    except ConfigurationError:
        print("Error: INVALID_URI", file=sys.stderr)
        sys.exit("INVALID_URI")

def chunk(text, size=300):
    # Split text into chunks with overlap
    text = re.sub(r"\s+", " ", text).strip()
    sentences = re.split(r"(?<=[.!?]) ", text)
    result, current, last = [], "", ""
    for s in sentences:
        if current and len(current) + len(s) + 1 > size:
            result.append(current)
            current = last  # overlap: last sentence of the previous chunk
        current = (current + " " + s) if current else s
        last = s
    if current:
        result.append(current)
    return result

def embed(text, key):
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
        print("Error: API_KEY_REJECTED", file=sys.stderr)
        sys.exit("API_KEY_REJECTED")
    r.raise_for_status()
    return r.json()["embedding"]["values"]

def ingest(path, user_id, chunks, key):
    source = os.path.basename(path)
    with open(path, encoding="utf-8") as f:
        pieces = chunk(f.read())
    chunks.delete_many({"source": source, "userId": user_id})
    for i, piece in enumerate(pieces):
        chunks.insert_one({
            "text": piece,
            "embedding": embed(piece, key),
            "source": source,
            "chunkIndex": i,
            "userId": user_id,
        })
        time.sleep(0.3)
        print(f"stored chunk {i + 1}/{len(pieces)}", flush=True)
    return len(pieces)

def search(question, chunks, key, k=3, user_id=None):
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

def keyword_search(question, chunks, k=10, user_id=None):
    pipeline = [
        {"$search": {
            "index": "text_index",
            "compound": {
                "must": [{"text": {"query": question, "path": "text"}}],
                "filter": [{"equals": {"path": "userId", "value": user_id}}],
            }
        }},
        {"$limit": k},
        {"$project": {"text": 1, "source": 1, "chunkIndex": 1}},
    ]
    return list(chunks.aggregate(pipeline))

def hybrid_search(question, chunks, key, k=3, user_id=None):
    vector_hits = search(question, chunks, key, 10, user_id)
    keyword_hits = keyword_search(question, chunks, 10, user_id)
    scores, docs = {}, {}
    for results in (vector_hits, keyword_hits):
        for rank, d in enumerate(results, start=1):
            docs[d["_id"]] = d
            scores[d["_id"]] = scores.get(d["_id"], 0) + 1 / (60 + rank)
    best = sorted(scores, key=scores.get, reverse=True)[:k]
    return [dict(docs[i], score=scores[i]) for i in best]

def answer(question, chunks, key, mode="hybrid", user_id=None):
    hits = hybrid_search(question, chunks, key, 3, user_id) if mode == "hybrid" else search(question, chunks, key, 3, user_id)
    context = "\n".join("- " + h["text"] for h in hits)
    prompt = (
        "Answer the question ONLY the context below, in at most 3 sentences. "
        "If the answer is not in the context, say \"I don't know based on the documents.\"\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    for attempt in range(4):
        r = requests.post(
            BASE + ANSWER_MODEL + ":generateContent",
            headers={"x-goog-api-key": key},
            json={"contents": [{"parts": [{"text": prompt}]}]},
            timeout=60,
        )
        if r.status_code in (400, 401, 403):
            print("Error: API_KEY_REJECTED", file=sys.stderr)
            sys.exit("API_KEY_REJECTED")
        if r.status_code in (429, 503) and attempt < 3:
            print(f"Gemini busy ({r.status_code}), retry {attempt + 1}")
            time.sleep((attempt + 1) * 5)
            continue
        break
    r.raise_for_status()
    text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
    return text, hits

if __name__ == "__main__":
    URI = os.environ.get("MONGODB_URI")
    KEY = os.environ.get("GEMINI_API_KEY")

    if not URI or not KEY:
        sys.exit("MISSING_CREDENTIALS: Set MONGODB_URI and GEMINI_API_KEY")

    chunks = get_mongo_collection(URI)
    
    if len(sys.argv) >= 4 and sys.argv[1] == "ingest":
        file_path = sys.argv[2]
        user = sys.argv[3]
        print(f"Stored {ingest(file_path, user, chunks, KEY)} chunks for user '{user}'")
    elif len(sys.argv) >= 4 and sys.argv[1] == "ask":
        user = sys.argv[2]
        args = sys.argv[3:]
        mode = "vector" if "--vector" in args else "hybrid"
        words = [w for w in args if w != "--vector"]
        question = " ".join(words)
        text, hits = answer(question, chunks, KEY, mode, user)
        print(f"\nUser: {user} | Mode: {mode}")
        print("\nAnswer: ", text)
        print("\nSources:")
        for h in hits:
            print(f" - ({h.get('score', 0):.3f}) {h['text']}")
    else:
        print('Usage:\n  python rag.py ingest <file.txt> <user_id>\n  python rag.py ask <user_id> "your question" [--vector]')
