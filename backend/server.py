from base64 import urlsafe_b64decode
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from copy import deepcopy
from functools import wraps
from io import BytesIO
from tempfile import TemporaryDirectory
from artifacts import Artifacts, supabase
from realtime import publish
from engine import *
import hashlib, sqlite3, subprocess, wave, uuid, threading, time
from flask import Flask, request, jsonify, send_file, send_from_directory, g, abort
from werkzeug.exceptions import HTTPException

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 26 * 1024 * 1024
hosted = os.getenv("RENDER") == "true"
frontend_origins = set(os.getenv("FRONTEND_ORIGINS", "").split())
runtime = Path(os.getenv("RUNTIME_DIR") or ROOT.parent / ".runtime")
runtime.mkdir(parents=True, exist_ok=True)
refid = os.getenv("SUPABASE_PROJECT_REF")
anon = os.getenv("SUPABASE_ANON_KEY")
service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
url = f"https://{refid}.supabase.co" if refid and anon else ""
sample_models = json.loads((ROOT / "sample_summaries/models.json").read_text())
samples = [
    with_ids(dict(
        call=c,
        result=verify(
            c,
            json.loads(
                (ROOT / "sample_summaries" / (c["call_id"] + ".json")).read_text(
                    encoding="utf8"
                )
            ),
        ),
        **sample_models.get(c["call_id"], {"version": "gemini", "model": "gemini-3.5-flash"}),
        done=[],
        reviews=[],
    ))
    for c in read_folder(ROOT / "transcripts")
]
sample_by_id = {r["call"]["call_id"]: r for r in samples}
dbpath = runtime / "calls.db"
with closing(sqlite3.connect(dbpath)) as db, db:
    db.execute("create table if not exists calls(id text primary key,data text)")
    db.execute("create table if not exists briefs(id text primary key,data text)")
lock = threading.Lock()
write_locks = {}
sessions = {}
compare_locks = {}
readers = ThreadPoolExecutor(8)


def signed_in_user(authorization):
    """Supabase confirms a token, then it is trusted for up to a minute so each request skips that round trip."""
    key = hashlib.sha256(authorization.encode()).digest()
    known = sessions.get(key)
    if known and known[1] > time.time():
        return known[0]
    r = supabase.get(url + "/auth/v1/user", headers=g.headers, timeout=15)
    if not r.ok:
        abort(401)
    user = r.json()
    if not user.get("app_metadata", {}).get("username"):
        abort(401)
    owner = str(uuid.UUID(user["id"]))
    try:
        payload = authorization.split(".")[1]
        expires = json.loads(urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))["exp"]
    except (IndexError, KeyError, TypeError, ValueError):
        return owner
    if len(sessions) > 1000:
        sessions.clear()
    sessions[key] = owner, min(expires, time.time() + 60)
    return owner


def one_write_at_a_time(view):
    """Edits read a call, change it and write it back, so two at once could lose one."""
    @wraps(view)
    def wrapped():
        with lock:
            turn = write_locks.setdefault(g.user, threading.Lock())
        with turn:
            return view()
    return wrapped

@app.before_request
def auth():
    if not hosted and request.host.split(":")[0] not in ("127.0.0.1", "localhost"):
        abort(403)
    if request.path == "/healthz":
        return
    if hosted:
        if not url or not service_key:
            abort(503, "Supabase is unavailable.")
        origin = request.headers.get("Origin")
        if origin and origin not in frontend_origins:
            abort(403)
        if request.method == "OPTIONS":
            return "", 204
    if request.method == "POST" and request.headers.get("X-Recall") != "1":
        abort(403)
    if not request.path.startswith("/api/") or request.path in (
        "/api/config",
        "/api/login",
    ):
        return
    g.user = "local"
    if url:
        g.headers = {
            "apikey": anon,
            "Authorization": request.headers.get("Authorization", ""),
        }
        g.user = signed_in_user(g.headers["Authorization"])


def live_user(token, origin):
    if hosted and origin not in frontend_origins:
        return None
    if not hosted and origin and not re.fullmatch(r"http://(?:localhost|127\.0\.0\.1)(?::\d+)?", origin):
        return None
    with app.test_request_context("/api/live", headers={"Authorization": "Bearer " + token}):
        try:
            auth()
            return g.user
        except (HTTPException, requests.RequestException, ValueError):
            return None


@app.after_request
def api_cors(response):
    if request.method == "POST" and response.status_code == 200 and request.path in {
        "/api/confirm", "/api/manage", "/api/done", "/api/samples", "/api/brief",
        "/api/reprocess", "/api/upload",
    }:
        publish(g.user, "workspace")
    if request.path.startswith("/api/"):
        response.vary.add("Origin")
        origin = request.headers.get("Origin")
        if origin in frontend_origins:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, X-Recall"
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.errorhandler(Exception)
def errors(e):
    if isinstance(e, HTTPException):
        return jsonify(error=e.description), e.code
    msg = (
        str(e)
        if isinstance(e, (RuntimeError, ValueError))
        and not isinstance(e, (requests.RequestException, UnicodeError))
        else "Check input format, service connection and configuration."
    )
    # 502 tells the browser a retry may help.
    return jsonify(error=msg[:250]), 502 if isinstance(e, requests.RequestException) else 400


def records(call_id=None):
    if url:
        return [
            with_ids(x["data"])
            for x in provider(
                supabase.get(
                    url + "/rest/v1/recall_calls",
                    params={"select": "data", **({} if call_id is None else {"call_id": "eq." + call_id})},
                    headers=g.headers,
                    timeout=20,
                )
            )
        ]
    with closing(sqlite3.connect(dbpath)) as db, db:
        saved = dict(db.execute("select id, data from calls"))
    # A deleted sample keeps an empty row, so it does not come back.
    found = [r for r in deepcopy(samples) if r["call"]["call_id"] not in saved]
    found += [with_ids(json.loads(x)) for x in saved.values() if x]
    return [r for r in found if call_id in (None, r["call"]["call_id"])]


def display_call(row):
    if is_model_call(row):
        return row
    sample = sample_by_id.get(row["call"]["call_id"])
    if sample and row["call"] == sample["call"] and not row.get("audio"):
        done_evidence = {
            (signal["subject"], signal["evidence"]["turn"])
            for signal in row["result"]["signals"]
            if signal["id"] in row["done"] and signal["type"] == "follow_up"
        }
        return {
            **deepcopy(sample),
            "done": [
                signal["id"]
                for signal in sample["result"]["signals"]
                if signal["type"] == "follow_up"
                and (signal["subject"], signal["evidence"]["turn"]) in done_evidence
            ],
        }
    return {
        **row,
        "model": "Reprocessing needed",
        "result": {"call_id": row["call"]["call_id"], "signals": []},
    }


def rows(call_id=None):
    return [display_call(r) for r in records(call_id)]


def artifacts():
    return Artifacts(runtime, g.user, url, service_key)


def saved_briefs(headers, investor_id=None):
    if url:
        found = provider(
            supabase.get(
                url + "/rest/v1/recall_briefs",
                params={"select": "investor_id,data", **({} if investor_id is None else {"investor_id": "eq." + investor_id})},
                headers=headers,
                timeout=20,
            )
        )
        return {x["investor_id"]: x["data"] for x in found}
    with closing(sqlite3.connect(dbpath)) as db, db:
        found = dict(db.execute("select id, data from briefs"))
    return {k: json.loads(v) for k, v in found.items() if investor_id in (None, k)}


def save_brief(investor_id, brief):
    if url:
        endpoint = url + "/rest/v1/recall_briefs"
        if brief is None:
            res = supabase.delete(endpoint, headers=g.headers, params={"investor_id": "eq." + investor_id}, timeout=20)
        else:
            res = supabase.post(endpoint, headers={**g.headers, "Prefer": "resolution=merge-duplicates"},
                                json={"investor_id": investor_id, "data": brief}, timeout=20)
        res.raise_for_status()
        return
    with closing(sqlite3.connect(dbpath)) as db, db:
        if brief is None:
            db.execute("delete from briefs where id=?", (investor_id,))
        else:
            db.execute("insert or replace into briefs values(?,?)", (investor_id, json.dumps(brief)))


def revision(history):
    """Changes when someone edits what a brief was written from."""
    source = [
        (r["call"]["call_id"], r["call"]["date"], r["result"]["signals"], [e.get("confirmed") for e in r["reviews"]])
        for r in history
    ]
    return hashlib.sha256(json.dumps(source, sort_keys=True).encode()).hexdigest()


def usable_brief(history, saved):
    """A saved brief lasts through edits and deletions. Only a call it has not seen replaces it."""
    if not saved or {r["call"]["call_id"] for r in history} - set(saved["calls"]):
        return None
    return still_valid(history, saved["value"])


def put(*changed, update=False):
    if url:
        headers = {**g.headers, "Prefer": "return=minimal"}
        if update:
            headers["Prefer"] += ",resolution=merge-duplicates"
        res = supabase.post(
            url + "/rest/v1/recall_calls",
            headers=headers,
            json=[{"call_id": r["call"]["call_id"], "data": r} for r in changed],
            timeout=20,
        )
        if not res.ok:
            raise RuntimeError(
                "Could not save call. Check database setup or duplicate ID."
            )
    else:
        with closing(sqlite3.connect(dbpath)) as db, db:
            for r in changed:
                cid = r["call"]["call_id"]
                db.execute("delete from calls where id=? and data is null", (cid,))
                db.execute(
                    ("insert or replace" if update else "insert")
                    + " into calls values(?,?)",
                    (cid, json.dumps(r)),
                )


def remove(call_ids):
    if url:
        for start in range(0, len(call_ids), 100):
            batch = ",".join(f'"{cid}"' for cid in call_ids[start : start + 100])
            supabase.delete(url + "/rest/v1/recall_calls", headers=g.headers,
                            params={"call_id": f"in.({batch})"}, timeout=20).raise_for_status()
        return
    with closing(sqlite3.connect(dbpath)) as db, db:
        for cid in call_ids:
            if cid in sample_by_id:
                db.execute("insert or replace into calls values(?,null)", (cid,))
            else:
                db.execute("delete from calls where id=?", (cid,))


@app.get("/api/config")
def config():
    return jsonify(
        url=url,
        key=anon if url else "",
        models=models,
        groq=bool(os.getenv("GROQ_API_KEY")),
        gemini=bool(os.getenv("GEMINI_API_KEY")),
        deepseek=bool(os.getenv("DEEPSEEK_API_KEY")),
    )


@app.post("/api/login")
def login():
    if not url or not service_key:
        return jsonify(error="Username sign-in is unavailable."), 503
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        abort(400)
    username = data.get("username")
    password = data.get("password")
    if not isinstance(username, str) or not isinstance(password, str):
        abort(400)
    username = username.strip().lower()
    invalid = ("Username or password is incorrect.", 401)
    if not re.fullmatch(r"[a-z0-9_]{3,32}", username) or not 1 <= len(password) <= 1024:
        return jsonify(error=invalid[0]), invalid[1]
    matches = provider(
        supabase.get(
            url + "/rest/v1/cambridge_usernames",
            headers={"apikey": service_key, "Authorization": "Bearer " + service_key},
            params={
                "select": "email,user_id",
                "username": "eq." + username,
                "limit": 1,
            },
            timeout=15,
        )
    )
    if not matches:
        return jsonify(error=invalid[0]), invalid[1]
    response = supabase.post(
        url + "/auth/v1/token",
        headers={"apikey": anon},
        params={"grant_type": "password"},
        json={"email": matches[0]["email"], "password": password},
        timeout=15,
    )
    if response.status_code == 429:
        return jsonify(error="Too many attempts. Try again shortly."), 429
    if response.status_code in (400, 401, 403):
        return jsonify(error=invalid[0]), invalid[1]
    session = provider(response)
    if session["user"]["id"] != matches[0]["user_id"]:
        return jsonify(error=invalid[0]), invalid[1]
    return (
        jsonify(
            access_token=session["access_token"], refresh_token=session["refresh_token"]
        ),
        200,
        {
            "Cache-Control": "no-store",
        },
    )


@app.get("/api/data")
def data():
    pending = readers.submit(saved_briefs, getattr(g, "headers", {}))
    available = rows()
    briefs = pending.result()
    people = grouped(available, lambda h: usable_brief(h, briefs.get(h[0]["call"]["investor_id"])))
    for p in people:
        p["comparing"] = compare_lock(p["id"]).locked()
        p["brief_outdated"] = p["brief_ready"] and briefs[p["id"]]["revision"] != revision(p["rows"])
    return jsonify(people)


def compare_lock(investor_id):
    with lock:
        return compare_locks.setdefault((g.user, investor_id), threading.Lock())


def investor_history(investor_id):
    return sorted(
        (r for r in rows() if r["call"]["investor_id"] == investor_id),
        key=lambda r: (r["call"]["date"], r["call"]["call_id"]),
    )


def compare_calls(investor_id, version, auto=False):
    """Write and save the brief, which holds the changes between calls. Hold compare_lock while calling."""
    history = investor_history(investor_id)
    if auto and (
        len(history) < 2
        or usable_brief(history, saved_briefs(getattr(g, "headers", {}), investor_id).get(investor_id)) is not None
    ):
        return
    try:
        value = generate_brief(history, version)
    except (ValueError, requests.RequestException):
        if not auto:
            raise
        value = generate_brief(history, version)  # Nobody is watching to press the button again.
    # Calls deleted while the model was writing must not come back through the brief.
    left = investor_history(investor_id)
    if left:
        save_brief(investor_id, dict(
            calls=[r["call"]["call_id"] for r in history], revision=revision(history), value=still_valid(left, value)
        ))


def compare_in_background(investor_id, version):
    owner, headers = g.user, dict(getattr(g, "headers", {}))
    turn = compare_lock(investor_id)
    # Taken here so the next page load already shows the comparison as running.
    held = turn.acquire(blocking=False)

    def worker():
        with app.app_context():
            g.user, g.headers = owner, headers
            if not held:
                turn.acquire()  # An earlier comparison has not seen this call.
            try:
                compare_calls(investor_id, version, auto=True)
            except Exception as exc:
                app.logger.warning("Comparison failed for %s: %s", investor_id, exc)
            finally:
                turn.release()
                publish(owner, "workspace")

    threading.Thread(target=worker, daemon=True).start()


@app.post("/api/brief")
def create_brief():
    body = request.json
    if not investor_history(body["id"]):
        abort(404)
    if body["version"] not in models:
        abort(400)
    turn = compare_lock(body["id"])
    if not turn.acquire(blocking=False):
        return jsonify(ok=True, pending=True)
    try:
        compare_calls(body["id"], body["version"])
    finally:
        turn.release()
    return jsonify(ok=True)


@app.post("/api/samples")
def load_samples():
    if not url or rows():
        abort(409)
    response = supabase.post(
        url + "/rest/v1/recall_calls",
        headers=g.headers,
        json=[{"call_id": r["call"]["call_id"], "data": r} for r in samples],
        timeout=30,
    )
    response.raise_for_status()
    return jsonify(ok=True)


@app.post("/api/done")
@one_write_at_a_time
def done():
    j = request.json
    r = next(iter(rows(str(j["call"]))), None)
    signal = next((s for s in r["result"]["signals"] if s["id"] == j["id"]), None) if r else None
    if signal is None:
        abort(404, "This promise has changed. Refresh and try again.")
    if signal["type"] != "follow_up" or type(j["done"]) is not bool:
        abort(400)
    r["done"] = [i for i in r["done"] if i != signal["id"]]
    if j["done"]:
        r["done"].append(signal["id"])
    put(r, update=True)
    return jsonify(ok=True)


@app.post("/api/manage")
@one_write_at_a_time
def manage():
    body = request.json
    action = body["action"]
    if action in ("rename_investor", "delete_investor"):
        affected = [r for r in rows() if r["call"]["investor_id"] == body["id"]]
    else:
        affected = rows(str(body["call"]))
    if not affected:
        abort(404)
    if action == "rename_investor":
        name = body["name"].strip()
        if not name or len(name) > 150:
            raise ValueError("Enter an investor name.")
        for row in affected:
            row["call"]["investor_name"] = name
        put(*affected, update=True)
        return jsonify(ok=True)
    if action in ("delete_investor", "delete_call"):
        files = []
        for row in affected:
            if row.get("audio"):
                key = str(uuid.UUID(row["audio"]))
                clips = [f'{key}/{turn["turn"]}.wav' for turn in row["call"]["turns"]]
                files += clips + [f"{key}/amounts.json", f"{key}/pending.json"]
        if files:
            artifacts().delete(files)
        investor_id, gone = affected[0]["call"]["investor_id"], {r["call"]["call_id"] for r in affected}
        left = [r for r in investor_history(investor_id) if r["call"]["call_id"] not in gone]
        brief = saved_briefs(getattr(g, "headers", {}), investor_id).get(investor_id)
        if brief:
            save_brief(investor_id, dict(brief, value=still_valid(left, brief["value"])) if left else None)
        remove([row["call"]["call_id"] for row in affected])
        return jsonify(ok=True)
    row = affected[0]
    if action == "edit_call":
        row["call"]["date"] = body["date"]
        check_call(row["call"])
    elif action in ("edit_signal", "delete_signal"):
        sid = body["signal_id"]
        index = next((i for i, s in enumerate(row["result"]["signals"]) if s["id"] == sid), None)
        if index is None:
            abort(404, "This signal has changed. Refresh and try again.")
        if action == "edit_signal":
            row["result"]["signals"][index] = dict(body["signal"], id=sid)
        else:
            row["result"]["signals"].pop(index)
            row["done"] = [i for i in row["done"] if i != sid]
            for entry in row.get("reviews", []):
                entry["indices"] = [i - (i > index) for i in entry["indices"] if i != index]
        verify(row["call"], row["result"])
    else:
        abort(400)
    put(row, update=True)
    return jsonify(ok=True)


@app.post("/api/reprocess")
def reprocess():
    body = request.json
    existing = next(
        iter(records(str(body["call"]))), None
    )
    if existing is None:
        abort(404)
    if is_model_call(existing) and (existing.get("audio") or existing.get("reviews")):
        abort(409)
    call = existing["call"]
    history = [
        r
        for r in rows()
        if r["call"]["investor_id"] == call["investor_id"]
        and (r["call"]["date"], r["call"]["call_id"]) < (call["date"], call["call_id"])
    ]
    replacement = extract(
        call, sorted(history, key=lambda r: r["call"]["date"]), body["version"]
    )
    old = existing["result"]["signals"]
    fresh = replacement["result"]["signals"]

    def identity(signal):
        return signal["type"], signal["subject"], signal["evidence"]["turn"]

    def matching(old_indices):
        targets = {identity(old[i]) for i in old_indices}
        return [i for i, signal in enumerate(fresh) if identity(signal) in targets]

    # Two promises can share an owner and turn. Completion carries over only when the match is certain.
    before, after = [identity(s) for s in old], [identity(s) for s in fresh]
    replacement["done"] = [
        fresh[after.index(key)]["id"]
        for s, key in zip(old, before)
        if s["id"] in existing["done"] and before.count(key) == after.count(key) == 1
    ]
    if existing.get("audio"):
        replacement["audio"] = existing["audio"]
    for review in existing.get("reviews", []):
        indices = matching(review["indices"])
        replacement["reviews"].append(dict(review, indices=indices))
        for i in indices:
            fresh[i]["amount_inr"] = review.get("confirmed")
    verify(call, replacement["result"])
    put(replacement, update=True)
    return jsonify(ok=True)


def silent(pcm):
    return not any(pcm)


def transcribe(file, folder):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise RuntimeError(
            "Add GROQ_API_KEY to .env and restart to transcribe recordings."
        )
    raw = file.read()
    if len(raw) > 25000000:
        raise ValueError("Audio exceeds 25 MB")
    # MP4 metadata can require seeking backwards to reach the audio samples.
    source = folder / "recording.upload"
    source.write_bytes(raw)
    decoded = subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            "-format_whitelist",
            "mov,wav,mp3,ogg,matroska,webm,aac,flac,amr,aiff,asf,3gp,3g2,m4a,mj2",
            "-xerror",
            "-i",
            str(source),
            "-map",
            "0:a:0",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "s16le",
            "pipe:1",
        ],
        capture_output=True,
        timeout=90,
    )
    source.unlink()
    pcm = decoded.stdout
    if decoded.returncode or not pcm:
        raise ValueError("Could not decode an audio track from this recording.")
    if silent(pcm):
        raise ValueError("The recording is silent.")
    res = provider(
        requests.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": "Bearer " + key},
            files={"file": ("call" + Path(file.filename).suffix, raw)},
            data={
                "model": "whisper-large-v3",
                "response_format": "verbose_json",
                "timestamp_granularities[]": "segment",
            },
            timeout=150,
        )
    )
    turns = []
    for seg in res["segments"]:
        if not seg["text"].strip():
            continue
        turns.append(
            dict(
                turn=len(turns) + 1,
                text=seg["text"].strip(),
                speaker="unknown",
                start=seg["start"],
                end=seg["end"],
            )
        )
    if not turns:
        raise ValueError("No speech could be transcribed from this recording.")
    return turns, pcm


def save_turn_clips(turns, pcm, folder):
    for turn in turns:
        start = max(0, int((turn["start"] - 0.35) * 16000))
        end = int((turn["end"] + 0.35) * 16000)
        audio = pcm[start * 2 : end * 2]
        if not audio:
            raise ValueError("Missing audio at transcript timestamp")
        with wave.open(str(folder / f"{turn['turn']}.wav"), "wb") as w:
            w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
            w.writeframes(audio)


def review_items(r):
    items = []
    for t in r["call"]["turns"]:
        vals = amounts(t["text"])
        linked = [
            (i, s["amount_inr"])
            for i, s in enumerate(r["result"]["signals"])
            if s["evidence"]["turn"] == t["turn"] and s["amount_inr"] is not None
        ]
        for _, a in linked:
            if a not in [v[0] for v in vals]:
                vals.append((a, "Extracted value", 1))
        # "in rupees" names a unit, not an amount; "... rupees" is a number the transcript lost.
        if not vals and re.search(
            r"(?i)(?<!\bin )\b(lakhs?|lacs?|crores?|thousand|INR)\b|₹|(?:\.\.|…)\s*rupees?\b", t["text"]
        ):
            vals = [(None, "Unclear", 1)]
        used = set()
        for v, label, scale in vals:
            choices = [v] if v else []
            for k in [scale] if scale > 1 else [10000000, 100000, 1000, 1]:
                if v and v % k == 0 and v // k in [*range(13, 20), *range(30, 100, 10)]:
                    n = v // k
                    choices.append((n // 10 + 10 if n >= 30 else (n - 10) * 10) * k)
                    break
            indices = [i for i, a in linked if a == v and i not in used]
            used.update(indices)
            items.append(
                dict(
                    turn=t["turn"],
                    text=t["text"],
                    choices=choices,
                    label=label,
                    indices=indices,
                )
            )
    return items


@app.post("/api/upload")
def upload():
    with TemporaryDirectory() as folder:
        return process_upload(Path(folder), request.files["file"], request.form)


upload_jobs = {}
upload_slots = threading.BoundedSemaphore(2)


def run_upload(job_id, owner, headers, form, file):
    def progress(stage):
        with lock:
            upload_jobs[job_id]["stage"] = stage
        publish(owner, "upload", job=job_id, stage=stage)

    with app.app_context():
        g.user, g.headers = owner, headers
        try:
            with TemporaryDirectory() as folder:
                response = process_upload(Path(folder), file, form, progress, job_id)
            outcome = {"result": response.get_json()}
        except Exception as exc:
            response, _ = errors(exc)
            outcome = response.get_json()
        finally:
            file.close()
            upload_slots.release()
        with lock:
            upload_jobs[job_id].update(outcome, finished=time.monotonic())
        publish(owner, "upload", job=job_id, finished=True)
        if "result" in outcome and "key" not in outcome["result"]:
            publish(owner, "workspace")


def expire_uploads():
    cutoff = time.monotonic() - 3600
    for key in list(upload_jobs):
        if upload_jobs[key].get("finished", float("inf")) < cutoff:
            del upload_jobs[key]


@app.post("/api/uploads")
def start_upload():
    from werkzeug.datastructures import FileStorage

    source = request.files["file"]
    form = request.form.to_dict()
    if form.get("version") not in models:
        raise ValueError("Select Gemini, Qwen, or DeepSeek for extraction.")
    if not upload_slots.acquire(blocking=False):
        return jsonify(error="Both upload slots are busy. Please try again shortly."), 429
    job_id = str(uuid.uuid4())
    try:
        # The request's stream closes as soon as we return 202.
        file = FileStorage(BytesIO(source.read()), filename=source.filename)
        with lock:
            expire_uploads()
            upload_jobs[job_id] = {"owner": g.user, "stage": "Reading file"}
        threading.Thread(
            target=run_upload,
            args=(job_id, g.user, getattr(g, "headers", {}), form, file),
            daemon=True,
        ).start()
    except Exception:
        upload_slots.release()
        with lock:
            upload_jobs.pop(job_id, None)
        raise
    return jsonify(job=job_id), 202


@app.get("/api/uploads/<uuid:job_id>")
def upload_status(job_id):
    key = str(job_id)
    with lock:
        expire_uploads()
        job = upload_jobs.get(key)
        if job and job["owner"] == g.user:
            return jsonify({k: job[k] for k in ("stage", "result", "error") if k in job})
    # A completed recording can still be reviewed after a service restart.
    pending = artifacts().read(f"{key}/pending.json")
    if pending:
        row = json.loads(pending)
        return jsonify(result=dict(key=key, call=row["call"]["call_id"], reviews=row["reviews"], turns=row["call"]["turns"],
                                   id=row["call"]["investor_id"]))
    return jsonify(error="Upload status expired. Check recent calls before uploading again."), 404


def process_upload(folder, file, f, progress=lambda stage: None, job_id=None):
    ext = Path(file.filename).suffix.lower()
    key = job_id or str(uuid.uuid4())
    audio = ext not in (".txt", ".json")
    if ext == ".json":
        c = json.loads(file.read().decode("utf-8-sig"))
    else:
        if audio:
            progress("Transcribing recording")
            turns, pcm = transcribe(file, folder)
        else:
            turns = []
            for line in file.read().decode("utf-8-sig").splitlines():
                if not line.strip():
                    continue
                m = re.match(
                    r"(?i)^\s*(counsell?or|advisor|adviser|investor|client|customer)\s*:\s*(.+)",
                    line,
                )
                speaker = (
                    (
                        "investor"
                        if m[1].lower() in ("investor", "client", "customer")
                        else "counsellor"
                    )
                    if m
                    else "unknown"
                )
                turns.append(
                    dict(
                        turn=len(turns) + 1,
                        speaker=speaker,
                        text=m[2] if m else line.strip(),
                    )
                )
        c = dict(
            call_id="C-" + key[:8],
            investor_id=f.get("id") or "INV-" + key[:8],
            investor_name=f["name"],
            date=f["date"],
            turns=turns,
        )
    check_call(c)
    progress("Checking call history")
    history = rows()
    if any(x["call"]["call_id"] == c["call_id"] for x in history):
        raise ValueError("This call ID already exists.")
    r = extract(
        c,
        sorted(
            [
                x
                for x in history
                if x["call"]["investor_id"] == c["investor_id"]
                and x["call"]["date"] <= c["date"]
            ],
            key=lambda x: x["call"]["date"],
        ),
        f["version"],
        audio=audio,
        progress=progress,
    )
    if audio:
        progress("Preparing evidence clips")
        c = r["call"]
        save_turn_clips(c["turns"], pcm, folder)
        r["audio"] = key
        r["reviews"] = review_items(r)
        store = artifacts()
        clips = sorted(folder.glob("*.wav"))
        uploaded = []
        try:
            for number, clip_file in enumerate(clips, 1):
                progress(f"Saving evidence clip {number} of {len(clips)}")
                name = f"{key}/{clip_file.name}"
                store.write(name, clip_file.read_bytes(), "audio/wav")
                uploaded.append(name)
            store.write_json(f"{key}/pending.json", r)
        except Exception:
            if uploaded:
                store.delete(uploaded)
            raise
        return jsonify(
            key=key, call=c["call_id"], reviews=r["reviews"], turns=c["turns"], id=c["investor_id"]
        )
    progress("Saving call")
    put(r)
    compare_in_background(c["investor_id"], f["version"])
    return jsonify(id=c["investor_id"], call=c["call_id"])


@app.get("/api/clip/<key>/<int:turn>")
def clip(key, turn):
    content = artifacts().read(f"{uuid.UUID(key)}/{turn}.wav")
    if content is None:
        abort(404)
    return send_file(BytesIO(content), mimetype="audio/wav", max_age=0)


@app.post("/api/confirm")
def confirm():
    j = request.json
    key = str(uuid.UUID(j["key"]))
    store = artifacts()
    path = f"{key}/pending.json"
    content = store.read(path)
    if content is None:
        abort(404)
    r = with_ids(json.loads(content))
    for n in j.get("extra", []):
        turn = next(t for t in r["call"]["turns"] if t["turn"] == n)
        r["reviews"].append(
            dict(
                turn=n,
                text=turn["text"],
                label="Added during review",
                indices=[],
                choices=[],
            )
        )
    if not is_model_call(r):
        raise ValueError(
            "This draft predates LLM summaries. Upload the recording again with Gemini or Qwen."
        )
    for entry, v in zip(r["reviews"], j["values"], strict=True):
        if v != None and (type(v) != int or v < 0):
            raise ValueError("Use non-negative whole rupees")
        entry["confirmed"] = v
        for i in entry["indices"]:
            s = r["result"]["signals"][i]
            s["amount_inr"] = v
    verify(r["call"], r["result"])
    existing = next(
        iter(records(r["call"]["call_id"])),
        None,
    )
    if existing is not None and existing != r:
        abort(409, "This call was already saved with different details.")
    store.write_json(f"{key}/amounts.json", r["reviews"])
    if existing is None:
        put(r)
    store.delete([path])
    with lock:
        if key in upload_jobs and upload_jobs[key]["owner"] == g.user:
            del upload_jobs[key]
    compare_in_background(r["call"]["investor_id"], r["version"])
    return jsonify(id=r["call"]["investor_id"])


@app.route("/")
@app.route("/<path:path>")
def front(path="index.html"):
    return send_from_directory(ROOT.parent / "frontend" / "dist", path)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5178, threaded=True)
