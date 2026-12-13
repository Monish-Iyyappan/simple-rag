import argparse
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import quote
import requests

ROOT = Path(__file__).resolve().parent
CASES_PATH = ROOT / "cases.json"
FIXTURES_DIR = ROOT / "fixtures"
REPORT_PATH = ROOT / "last_report.json"

def select_cases(all_cases, suites, run_all):
    if run_all:
        return list(all_cases)
    if suites:
        wanted = set(suites)
        return [c for c in all_cases if c.get("suite") in wanted]
    return [c for c in all_cases if c.get("enabled") is True]

def collect_needed_fixtures(selected_cases, support_images):
    available = {p.name for p in FIXTURES_DIR.iterdir() if p.is_file()}
    needed = []
    for case in selected_cases:
        if case.get("requires_images") and not support_images:
            continue
        candidates = []
        if case.get("fixture"):
            candidates.append(case["fixture"])
        if case.get("expected_source"):
            candidates.append(case["expected_source"])
        candidates.extend(case.get("query_images", []))
        if not candidates and not case.get("requires_images"):
            candidates.append("eval_notes.txt")
        for name in candidates:
            if name in available and name not in needed:
                needed.append(name)
    return needed

def safe_request(method, url, **kwargs):
    """Central HTTP helper that converts network/timeout errors into plain English (no stack trace)."""
    try:
        return requests.request(method, url, **kwargs)
    except requests.RequestException:
        raise RuntimeError("Cannot connect to the server. Please try again.")


def grade_rule_based(case, answer, sources):
    ans_low = answer.lower()
    errors = []
    for kw in case.get("must_include", []):
        if kw.lower() not in ans_low:
            errors.append(f"missing '{kw}'")
    for kw in case.get("must_not_include", []):
        if kw.lower() in ans_low:
            errors.append(f"forbidden '{kw}' found")
    expected_src = case.get("expected_source")
    if expected_src:
        # Java returns {source, text} dicts; Python returns plain chunk strings
        structured = [s for s in sources if isinstance(s, dict)]
        if structured:
            if not any(expected_src in (s.get("source") or "") for s in structured):
                errors.append(f"source '{expected_src}' not retrieved")
        elif not sources:
            errors.append(f"no chunks retrieved for '{expected_src}'")
    return errors

def judge_with_gemini(question,answer, rubric, api_key):
    if not api_key or not rubric:
        return None
    prompt = (
        f"Question: {question}\nAnswer: {answer}\nRubric: {rubric}\n"
        'Reply ONLY with JSON like {"score": 5, "reason": "short reason"} (1=fail, 5=exact).'
    )
    try:
        r = safe_request(
            "POST",
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
            headers={"x-goog-api-key": api_key},
            json={"contents": [{"parts": [{"text": prompt}]}]},
            timeout=30,
        )
    except RuntimeError as err:
        return {"score": 0, "reason": str(err)}
    if r.status_code != 200:
        return {"score": 0, "reason": f"Judge HTTP {r.status_code}"}
    raw = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
    try:
        start, end = raw.find("{"), raw.rfind("}") + 1
        return json.loads(raw[start:end])
    except Exception:
        return {"score": 0, "reason": "Unparseable judge response"}

def run_one_case(base, headers, case, mode_override, use_judge):
    t0 = time.perf_counter()
    kind = case["kind"]
    mode = mode_override or case.get("mode", "vector")
    if kind == "duplicate_upload":
        fname = case["fixture"]
        with (FIXTURES_DIR / fname).open("rb") as f:
            r = safe_request("POST", f"{base}/ingest", headers=headers, files={"file": (fname, f)}, timeout=30)
        ms = int((time.perf_counter() - t0) * 1000)
        ok = r.status_code == case["expected_status"]
        return {"id": case["id"], "mode": "-", "status": "PASS" if ok else "FAIL", "ms": ms, "detail": f"HTTP {r.status_code}"}
    if kind == "ask_image":
        files = [("images", (img, (FIXTURES_DIR / img).open("rb"))) for img in case["query_images"]]
        try:
            r = safe_request(
                "POST",
                f"{base}/ask-image",
                headers=headers,
                files=files,
                data={"question": case.get("question", ""), "mode": mode},
                timeout=60,
            )
        finally:
            for _, (_, fh) in files:
                fh.close()
    else:
        r = safe_request(
            "POST",
            f"{base}/ask",
            headers=headers,
            json={"question": case["question"], "mode": mode},
            timeout=60,
        )
    ms = int((time.perf_counter() - t0) * 1000)
    if r.status_code != 200:
        return {"id": case["id"], "mode": mode, "status": "FAIL", "ms": ms, "detail": f"HTTP {r.status_code}"}
    body = r.json()
    errors = grade_rule_based(case, body.get("answer", ""), body.get("sources", []))
    judge_info = None
    if use_judge:
        judge_info = judge_with_gemini(
            case.get("question", ""), body.get("answer", ""), case.get("judge_rubric", ""), os.getenv("GEMINI_API_KEY", "")
        )
        if judge_info and judge_info.get("score", 0) < 3:
            errors.append(f"judge score {judge_info['score']}/5")
    return {
        "id": case["id"],
        "mode": mode,
        "status": "PASS" if not errors else "FAIL",
        "ms": ms,
        "detail": "; ".join(errors) if errors else "ok",
        "judge": judge_info,
    }
def main():
    parser = argparse.ArgumentParser(description="Run Folio Lens RAG evals (off by default).")
    parser.add_argument("--url", default="http://localhost:8080", help="Backend base URL")
    parser.add_argument("--username", default=os.getenv("EVAL_USERNAME", ""))
    parser.add_argument("--password", default=os.getenv("EVAL_PASSWORD", ""))
    parser.add_argument("--suite", action="append", default=[], help="Suite name to run")
    parser.add_argument("--all", action="store_true", help="Run all suites")
    parser.add_argument("--mode", choices=["vector", "hybrid"], help="Override search mode")
    parser.add_argument("--compare", action="store_true", help="Compare vector vs hybrid on each ask case")
    parser.add_argument("--judge", action="store_true", help="Enable optional Gemini judge score")
    parser.add_argument("--keep-fixtures", action="store_true", help="Keep uploaded test files in DB")
    args = parser.parse_args()
    data = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    selected = select_cases(data["cases"], args.suite, args.all)
    if not selected:
        suites = sorted({c["suite"] for c in data["cases"]})
        print("0 evals enabled (all off by default to protect Gemini quota).")
        print(f"Available suites: {', '.join(suites)}")
        print("Enable cases in evals/cases.json or pass --suite <name> / --all.")
        return 0
    if not args.username or not args.password:
        print("Set EVAL_USERNAME and EVAL_PASSWORD (or pass --username / --password).", file=sys.stderr)
        return 1
    base = args.url.rstrip("/")
    try:
        login = safe_request(
            "POST",
            f"{base}/login",
            json={"username": args.username, "password": args.password},
            timeout=15,
        )
    except RuntimeError as err:
        print(f"{err} (Tried {base} — make sure Java 8080 or Python 8000 is running.)", file=sys.stderr)
        return 1
    if login.status_code != 200:
        print(f"Login failed (HTTP {login.status_code}).", file=sys.stderr)
        return 1
    headers = {"Authorization": f"Bearer {login.json()['token']}"}
    try:
        caps_res = safe_request("GET", f"{base}/capabilities", headers=headers, timeout=15)
        supports_images = caps_res.json().get("supportsImages", False) if caps_res.status_code == 200 else False
    except RuntimeError:
        supports_images = False
    needed_fixtures = collect_needed_fixtures(selected, supports_images)
    uploaded_by_us = []
    results = []
    try:
        for fname in needed_fixtures:
            path = FIXTURES_DIR / fname
            with path.open("rb") as f:
                r = safe_request("POST", f"{base}/ingest", headers=headers, files={"file": (fname, f)}, timeout=60)
            if r.status_code == 200:
                uploaded_by_us.append(fname)
            elif r.status_code == 409:
                print(f"Note: {fname} already in DB; reusing for this run.")
            else:
                print(f"Fixture upload failed for {fname}: HTTP {r.status_code}", file=sys.stderr)
                return 1
        if uploaded_by_us:
            # Atlas Vector/Text Search indexes new chunks asynchronously after upload
            print("Waiting 4s for search index...", flush=True)
            time.sleep(4)

        def print_row(row):
            extra = f" | judge {row['judge']['score']}/5" if row.get("judge") else ""
            print(f"[{row['status']:4}] {row['id']:30} ({row['mode']:6}) {row['ms']:5}ms  {row['detail']}{extra}", flush=True)

        modes_to_run = ["vector", "hybrid"] if args.compare else [args.mode]
        for case in selected:
            if case.get("requires_images") and not supports_images:
                row = {"id": case["id"], "mode": "-", "status": "SKIP", "ms": 0, "detail": "Python backend"}
                results.append(row)
                print_row(row)
                continue
            if case["kind"] == "duplicate_upload" or not args.compare:
                row = run_one_case(base, headers, case, args.mode, args.judge)
                results.append(row)
                print_row(row)
                time.sleep(2)  # Gentle spacing for free-tier RPM
            else:
                for m in modes_to_run:
                    row = run_one_case(base, headers, case, m, args.judge)
                    results.append(row)
                    print_row(row)
                    time.sleep(2)
    except RuntimeError as err:
        print(err, file=sys.stderr)
        return 1
    finally:
        if not args.keep_fixtures:
            for fname in uploaded_by_us:
                try:
                    safe_request("DELETE", f"{base}/documents/{quote(fname, safe='')}", headers=headers, timeout=15)
                except RuntimeError:
                    pass
    REPORT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
    if args.compare:
        for m in ("vector", "hybrid"):
            m_rows = [r for r in results if r["mode"] == m and r["status"] in ("PASS", "FAIL")]
            passed = sum(1 for r in m_rows if r["status"] == "PASS")
            print(f"Summary {m:6}: {passed}/{len(m_rows)} passed")
    failed = sum(1 for r in results if r["status"] == "FAIL")
    return 1 if failed else 0
if __name__ == "__main__":
    raise SystemExit(main())
