from contextlib import closing
from io import BytesIO
from tempfile import TemporaryDirectory
from artifacts import Artifacts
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
jobs = {}
lock = threading.Lock()
for v in models:
    cache = runtime / ("llm-" + v + ".json")
    if cache.exists():
        jobs[v] = json.loads(cache.read_text())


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
        r = requests.get(url + "/auth/v1/user", headers=g.headers, timeout=15)
        if not r.ok:
            abort(401)
        user = r.json()
        if not user.get("app_metadata", {}).get("username"):
            abort(401)
        g.user = str(uuid.UUID(user["id"]))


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
    return jsonify(error=msg[:250]), 400


def records():
    if url:
        return [
            with_ids(x["data"])
            for x in provider(
                requests.get(
                    url + "/rest/v1/recall_calls?select=data",
                    headers=g.headers,
                    timeout=20,
                )
            )
        ]
    with closing(sqlite3.connect(dbpath)) as db, db:
        return [
            *samples,
            *[with_ids(json.loads(x[0])) for x in db.execute("select data from calls") if x[0]],
        ]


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
            **sample,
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


def rows():
    return [
        display_call(r) for r in {x["call"]["call_id"]: x for x in records()}.values()
    ]


def artifacts():
    return Artifacts(runtime, g.user, url, service_key)


def brief_path(history):
    source = [
        {k: r[k] for k in ("call", "result", "version", "reviews")} for r in history
    ]
    revision = hashlib.sha256(
        json.dumps({"v": 3, "calls": source}, sort_keys=True).encode()
    ).hexdigest()
    return f"briefs/{revision}.json"


def saved_brief(history):
    content = artifacts().read(brief_path(history))
    return validate_brief(history, json.loads(content)) if content is not None else None


def put(r, update=False):
    cid = r["call"]["call_id"]
    if url:
        headers = {**g.headers, "Prefer": "return=minimal"}
        if update:
            headers["Prefer"] += ",resolution=merge-duplicates"
        res = requests.post(
            url + "/rest/v1/recall_calls",
            headers=headers,
            json={"call_id": cid, "data": r},
            timeout=20,
        )
        if not res.ok:
            raise RuntimeError(
                "Could not save call. Check database setup or duplicate ID."
            )
    else:
        with closing(sqlite3.connect(dbpath)) as db, db:
            db.execute(
                ("insert or replace" if update else "insert")
                + " into calls values(?,?)",
                (cid, json.dumps(r)),
            )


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
        requests.get(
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
    response = requests.post(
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
    return jsonify(grouped(rows(), saved_brief))


MODEL_KEYS = {
    "gemini": "GEMINI_API_KEY",
    "qwen": "GROQ_API_KEY",
    "deepseek": "DEEPSEEK_API_KEY",
}
brief_inflight = set()


def investor_history(investor_id):
    return sorted(
        (r for r in rows() if r["call"]["investor_id"] == investor_id),
        key=lambda r: (r["call"]["date"], r["call"]["call_id"]),
    )


def ensure_brief(investor_id, version, *, auto=False, progress=None):
    history = investor_history(investor_id)
    if not history:
        return None
    if auto and len(history) < 2:
        return False
    if version not in models or not os.getenv(MODEL_KEYS[version]):
        if auto:
            return False
        raise RuntimeError(f"Configure {version} in .env and restart.")
    path = brief_path(history)
    if auto and saved_brief(history) is not None:
        return True
    key = (g.user, path)
    with lock:
        if key in brief_inflight:
            return "pending"
        brief_inflight.add(key)
    try:
        if progress:
            progress("Comparing with previous calls")
        generated = generate_brief(history, version)
        artifacts().write_json(path, generated)
        return True
    finally:
        with lock:
            brief_inflight.discard(key)


def schedule_auto_brief(investor_id, version):
    history = investor_history(investor_id)
    if len(history) < 2 or version not in models or not os.getenv(MODEL_KEYS[version]):
        return
    owner = g.user
    headers = dict(getattr(g, "headers", {}))

    def worker():
        with app.app_context():
            g.user, g.headers = owner, headers
            try:
                if ensure_brief(investor_id, version, auto=True) is True:
                    publish(owner, "workspace")
            except Exception as exc:
                app.logger.warning("Auto-brief failed for %s: %s", investor_id, exc)

    threading.Thread(target=worker, daemon=True).start()


@app.post("/api/brief")
def create_brief():
    body = request.json
    history = investor_history(body["id"])
    if not history:
        abort(404)
    if body["version"] not in models:
        abort(400)
    if body.get("auto") and saved_brief(history) is not None:
        return jsonify(ok=True, cached=True)
    outcome = ensure_brief(body["id"], body["version"], auto=bool(body.get("auto")))
    if outcome == "pending":
        return jsonify(ok=True, pending=True)
    return jsonify(ok=True)


@app.post("/api/samples")
def load_samples():
    if not url or rows():
        abort(409)
    response = requests.post(
        url + "/rest/v1/recall_calls",
        headers=g.headers,
        json=[{"call_id": r["call"]["call_id"], "data": r} for r in samples],
        timeout=30,
    )
    response.raise_for_status()
    return jsonify(ok=True)


@app.post("/api/done")
def done():
    j = request.json
    r = next((r for r in rows() if r["call"]["call_id"] == j["call"]), None)
    signal = next((s for s in r["result"]["signals"] if s["id"] == j["id"]), None) if r else None
    if signal is None:
        abort(404, "This promise has changed. Refresh and try again.")
    if signal["type"] != "follow_up" or type(j["done"]) is not bool:
        abort(400)
    r["done"] = [i for i in r["done"] if i != signal["id"]]
    if j["done"]:
        r["done"].append(signal["id"])
    put(r, True)
    return jsonify(ok=True)


@app.post("/api/manage")
def manage():
    body = request.json
    action = body["action"]
    available = rows()
    if action == "rename_investor":
        name = body["name"].strip()
        if not name or len(name) > 150:
            raise ValueError("Enter an investor name.")
        affected = [r for r in available if r["call"]["investor_id"] == body["id"]]
        if not affected:
            abort(404)
        for row in affected:
            row["call"]["investor_name"] = name
            put(row, True)
        return jsonify(ok=True)
    if action == "delete_investor":
        affected = [r for r in available if r["call"]["investor_id"] == body["id"]]
        if not affected:
            abort(404)
    else:
        affected = [r for r in available if r["call"]["call_id"] == body["call"]]
        if not affected:
            abort(404)
    if action in ("delete_investor", "delete_call"):
        for row in affected:
            if row.get("audio"):
                key = str(uuid.UUID(row["audio"]))
                clips = [f'{key}/{turn["turn"]}.wav' for turn in row["call"]["turns"]]
                artifacts().delete(clips + [f"{key}/amounts.json", f"{key}/pending.json"])
            if url:
                response = requests.delete(url + "/rest/v1/recall_calls", headers=g.headers,
                                           params={"call_id": "eq." + row["call"]["call_id"]}, timeout=20)
                response.raise_for_status()
            else:
                with closing(sqlite3.connect(dbpath)) as db, db:
                    db.execute("delete from calls where id=?", (row["call"]["call_id"],))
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
    put(row, True)
    return jsonify(ok=True)


@app.post("/api/reprocess")
def reprocess():
    body = request.json
    existing = next(
        (r for r in records() if r["call"]["call_id"] == body["call"]), None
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
    put(replacement, True)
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
        if not vals and re.search(
            r"(?i)\b(lakhs?|lacs?|crores?|rupees?|thousand|INR)\b|₹", t["text"]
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
    try:
        ensure_brief(c["investor_id"], f["version"], auto=True, progress=progress)
    except Exception as exc:
        app.logger.warning("Auto-brief failed for %s: %s", c["investor_id"], exc)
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
        (row for row in records() if row["call"]["call_id"] == r["call"]["call_id"]),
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
    schedule_auto_brief(r["call"]["investor_id"], r["version"])
    return jsonify(id=r["call"]["investor_id"])


def evaluate(v):
    checkpoint = runtime / ("llm-" + v + "-partial.json")
    try:
        results = []
        calls = read_folder(ROOT / "transcripts")
        if checkpoint.exists():
            cached = json.loads(checkpoint.read_text(encoding="utf8"))
            if all(
                r["model"] == models[v] and r["call"] == c
                for r, c in zip(cached, calls)
            ):
                for r in cached:
                    verify(r["call"], r["result"])
                results = cached
        for c in calls[len(results) :]:
            jobs[v] = {"progress": len(results)}
            publish(None, "scores")
            if results:
                time.sleep(25 if v == "qwen" else 14 if v == "gemini" else 1)
            results.append(
                extract(
                    c,
                    [
                        r
                        for r in results
                        if r["call"]["investor_id"] == c["investor_id"]
                    ],
                    v,
                )
            )
            save(checkpoint, results)
        jobs[v] = dict(**score(results), model=models[v])
        save(runtime / ("llm-" + v + ".json"), jobs[v])
        checkpoint.unlink(missing_ok=True)
    except Exception as e:
        jobs[v] = {
            "error": (
                str(e)
                if isinstance(e, RuntimeError)
                else "Extraction failed. Check provider and retry."
            )
        }


    finally:
        publish(None, "scores")


@app.route("/api/scores", methods=["GET", "POST"])
def scores():
    for name in models:
        cache = runtime / ("llm-" + name + ".json")
        if name not in jobs and cache.exists():
            jobs[name] = json.loads(cache.read_text())
    if request.method == "POST":
        v = request.json["version"]
        if v not in models:
            abort(400)
        with lock:
            if "progress" not in jobs.get(v, {}):
                jobs[v] = {"progress": 0}
                threading.Thread(target=evaluate, args=(v,), daemon=True).start()
    return jsonify(jobs)


@app.route("/")
@app.route("/<path:path>")
def front(path="index.html"):
    return send_from_directory(ROOT.parent / "frontend" / "dist", path)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5178, threaded=True)
