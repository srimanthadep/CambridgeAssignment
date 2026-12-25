"""Run the desktop and mobile smoke checks against isolated synthetic data."""

import os, tempfile, subprocess, threading
from pathlib import Path
from werkzeug.serving import make_server

for key in [
    "SUPABASE_PROJECT_REF",
    "SUPABASE_ANON_KEY",
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "DEEPSEEK_API_KEY",
]:
    os.environ[key] = ""
import server
import engine
from test_recall import upload_fixture
from contextlib import closing
import sqlite3
from unittest.mock import patch


def fixture_model(prompt, version, validate, schema=None):
    if "Current call: " in prompt:
        return validate(upload_fixture(prompt))
    call = server.samples[0]["call"]
    turn = call["turns"][0]
    return validate(
        dict(
            overview=[
                dict(
                    summary="Model overview fixture",
                    evidence=dict(
                        call=call["call_id"], turn=turn["turn"], quote=turn["text"]
                    ),
                )
            ],
            current=[],
            changes=[],
            task_updates=[],
        )
    )


with tempfile.TemporaryDirectory() as folder:
    (server.ROOT.parent / "frontend" / ".runtime").mkdir(exist_ok=True)
    server.runtime = Path(folder)
    server.dbpath = server.runtime / "test.db"
    with closing(sqlite3.connect(server.dbpath)) as db, db:
        db.execute("create table calls(id text primary key, data text)")
        db.execute("create table briefs(id text primary key, data text)")
    instance = make_server("127.0.0.1", 0, server.app)
    threading.Thread(target=instance.serve_forever, daemon=True).start()
    try:
        with patch.dict(os.environ, GROQ_API_KEY="fixture"), patch.object(
            engine, "model_json", fixture_model
        ):
            subprocess.run(
                ["node", "review.cjs", str(instance.server_port)],
                cwd=server.ROOT.parent / "frontend",
                check=True,
            )
    finally:
        instance.shutdown()
        instance.server_close()
