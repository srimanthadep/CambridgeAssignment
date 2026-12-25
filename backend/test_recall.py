from contextlib import closing
import unittest, io, os, tempfile, wave, json, sqlite3
import time
from copy import deepcopy
from unittest.mock import patch, Mock
from pathlib import Path
from datetime import date
import server
from engine import (
    amounts,
    when,
    run,
    verify,
    grouped,
    score,
    llm,
    extract,
    ROOT,
    ValidationError,
    generate_brief,
)


def upload_fixture(prompt):
    call = json.loads(prompt.split("Current call: ", 1)[1])
    first, second = call["turns"]
    first_text, second_text = first["text"], second["text"]
    if "resolved_objections" in prompt:
        return dict(events=[], resolved_objections=[], actions=[
            dict(turn=second["turn"], subject="counsellor", summary="Call the investor",
                 timeframe=None, amount_inr=None)
        ])
    phrase = next(
        text
        for text in ("17 lakh", "fifteen lakhs", "thirty lakh")
        if text in first_text
    )
    return dict(
        call_id=call["call_id"],
        signals=[
            dict(
                type="goal",
                subject="investor",
                summary="Save for education",
                amount_inr=None,
                timeframe=None,
                evidence=dict(turn=first["turn"], quote=first_text),
                amount_source=dict(turn=first["turn"], quote=phrase),
            ),
            dict(
                type="follow_up",
                subject="counsellor",
                summary="Call the investor",
                amount_inr=None,
                timeframe=None,
                evidence=dict(turn=second["turn"], quote=second_text),
                **(
                    {"date_source": dict(turn=second["turn"], quote="after one week")}
                    if "after one week" in second_text
                    else {}
                )
            ),
        ],
    )


class Checks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        folder = Path(self.temp.name)
        dbpath = folder / "test.db"
        with closing(sqlite3.connect(dbpath)) as db, db:
            db.execute("create table calls(id text primary key,data text)")
        context = patch.multiple(server, url="", runtime=folder, dbpath=dbpath)
        context.start()
        self.addCleanup(context.stop)
        self.http = server.app.test_client()
        self.headers = {"X-Recall": "1"}

    def test_all(self):
        rows = deepcopy(server.samples)
        self.assertEqual(len(rows), 10)
        self.assertEqual(len(grouped(rows)), 6)
        self.assertEqual(score(rows)["total"], 36)
        for r in rows:
            verify(r["call"], r["result"])
        with self.assertRaisesRegex(ValueError, "Select Gemini, Qwen, or DeepSeek"):
            extract(rows[0]["call"], [], "python")

    def test_review_restores_events_and_splits_owners(self):
        call = dict(call_id="R", date="2026-08-10", turns=[
            dict(turn=1, text="My son just started high school."),
            dict(turn=2, text="I'll send the statement on 5 September. Call me after that."),
        ])
        def item(turn, subject, summary):
            return dict(turn=turn, subject=subject, summary=summary, amount_inr=None, timeframe=None)
        result = dict(
            events=[dict(item(1, "son", "Son started high school"), category="education_start",
                         impact="Starts the funding timeline")],
            actions=[item(2, "investor", "Send statement"), item(2, "counsellor", "Call after receipt")],
            resolved_objections=[],
        )
        with patch("engine.model_json", side_effect=lambda p, v, check, schema: check(deepcopy(result))):
            reviewed = server.review_signals(call, [], "qwen")
            self.assertEqual([s["timeframe"] for s in reviewed], ["2026-08", "2026-09-05", "2026-09-05"])
            self.assertEqual([s["subject"] for s in reviewed], ["son", "investor", "counsellor"])
            result["events"][0]["turn"] = 99
            with self.assertRaises(ValueError):
                server.review_signals(call, [], "qwen")

    def test_model_brief(self):
        r = server.samples[0]
        t = r["call"]["turns"][0]
        evidence = dict(call=r["call"]["call_id"], turn=t["turn"], quote=t["text"])
        payload = dict(
            overview=[dict(summary="Model overview fixture", evidence=evidence)],
            current=[],
            changes=[],
            task_updates=[],
        )
        with patch(
            "engine.model_json",
            side_effect=lambda prompt, version, check: check(payload),
        ):
            result = generate_brief([r], "qwen")
            view = grouped([r], lambda history: result)[0]
            self.assertEqual(view["overview"][0]["summary"], "Model overview fixture")
            evidence["quote"] = "Fabricated citation"
            with self.assertRaises(ValueError):
                generate_brief([r], "qwen")

    def test_amount_review_requires_a_money_cue(self):
        record = dict(call=dict(turns=[
            dict(turn=9, text="Good. Shall we begin with a monthly amount?"),
            dict(turn=10, text="I can invest fifteen lakhs."),
            dict(turn=11, text="It was ... lakhs."),
        ]), result=dict(signals=[]))
        reviews = server.review_items(record)
        self.assertEqual([a["turn"] for a in reviews], [10, 11])
        self.assertEqual(reviews[0]["choices"], [1500000, 5000000])
        self.assertEqual(reviews[1]["label"], "Unclear")

    def test_background_upload(self):
        with patch("engine.model_json", side_effect=lambda prompt, version, check, schema: check(upload_fixture(prompt))):
            response = self.http.post("/api/uploads", headers=self.headers, data=dict(
                name="Test", date="2027-01-01", version="qwen",
                file=(io.BytesIO(b"I need 17 lakh.\nThen call me."), "call.txt"),
            ))
            self.assertEqual(response.status_code, 202)
            path = "/api/uploads/" + response.json["job"]
            for _ in range(100):
                status = self.http.get(path).json
                if "result" in status or "error" in status:
                    break
                time.sleep(0.02)
            self.assertIn("result", status, status)
            self.assertIn(status["result"]["id"], [p["id"] for p in self.http.get("/api/data").json])

    def test_rupees(self):
        self.assertEqual(amounts("one crore fifty lakh")[0][0], 15000000)
        self.assertEqual(
            [
                v[0]
                for v in amounts(
                    "₹3,25,000 and 1.5 crore, thirty-five lakhs, eighteen thousand"
                )
            ],
            [325000, 15000000, 3500000, 18000],
        )

    def test_time(self):
        self.assertIsNone(when("February 31", date(2027, 1, 1)))
        self.assertIsNone(when("I may need the money", date(2027, 1, 1)))
        d = date(2026, 12, 30)
        for text, answer in [
            ("after one week", "2027-01-06"),
            ("next Monday", "2027-01-04"),
            ("in three months", "2027-03"),
            ("tomorrow", "2026-12-31"),
            ("two years from now", "2028"),
        ]:
            self.assertEqual(when(text, d), answer)

    def test_bad_evidence(self):
        c = server.samples[0]["call"]
        r = deepcopy(server.samples[0]["result"])
        r["signals"][0]["evidence"]["quote"] = "NOT SAID"
        with self.assertRaises(ValueError):
            verify(c, r)
        with self.assertRaises(ValidationError):
            verify(c, {"call_id": "C01"})

    @patch.dict(os.environ, GROQ_API_KEY="fixture", GEMINI_API_KEY="fixture", DEEPSEEK_API_KEY="fixture")
    @patch("engine.requests.post")
    def test_provider_retry(self, post):
        c = server.samples[0]["call"]
        r = server.normalize(c, deepcopy(server.samples[0]["result"]))
        post.return_value.json.side_effect = [
            {},
            {"choices": [{"message": {"content": json.dumps(r)}}]},
        ]
        self.assertEqual(llm(c, [], "qwen"), r)
        post.return_value.json.side_effect = [{}, {}]
        with self.assertRaises(ValueError):
            llm(c, [], "gemini")
        post.return_value.json.side_effect = [
            {"candidates": [{"content": {"parts": [{"text": json.dumps(r)}]}}]}
        ]
        self.assertEqual(llm(c, [], "gemini"), r)
        post.return_value.json.side_effect = [
            {"choices": [{"message": {"content": json.dumps(r)}}]}
        ]
        self.assertEqual(llm(c, [], "deepseek"), r)

    @patch(
        "engine.model_json",
        side_effect=lambda prompt, version, check, schema=None: check(
            upload_fixture(prompt)
        ),
    )
    def test_txt(self, model):
        x = self.http.post(
            "/api/upload",
            headers=self.headers,
            data=dict(
                name="Tester",
                date="2027-01-02",
                version="qwen",
                file=(
                    io.BytesIO(
                        b"Investor: I need 17 lakh for college.\nCounsellor: I'll call you after one week."
                    ),
                    "file.txt",
                ),
            ),
        )
        self.assertEqual(x.status_code, 200, x.json)
        p = next(p for p in self.http.get("/api/data").json if p["id"] == x.json["id"])
        self.assertEqual(p["tasks"][0]["timeframe"], "2027-01-09")
        self.assertEqual(p["rows"][0]["result"]["signals"][0]["amount_inr"], 1700000)
        self.assertEqual(
            self.http.post(
                "/api/done", headers=self.headers, json=p["tasks"][0]
            ).status_code,
            200,
        )

    @patch.dict(os.environ, GROQ_API_KEY="fixture")
    @patch("server.silent", lambda pcm: False)
    @patch("server.requests.post")
    @patch(
        "engine.model_json",
        side_effect=lambda prompt, version, check, schema=None: check(
            upload_fixture(prompt)
        ),
    )
    def test_audio_review(self, model, post):
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
            w.writeframes(bytes(32000))
        buf.seek(0)
        post.return_value.json.return_value = {
            "segments": [
                {"text": "I need fifteen lakhs for college.", "start": 0, "end": 0.5},
                {"text": "Then call me.", "start": 0.5, "end": 1},
            ]
        }
        x = self.http.post(
            "/api/upload",
            headers=self.headers,
            data=dict(
                name="Test",
                date="2027-01-01",
                version="qwen",
                file=(buf, "fixture.wav"),
            ),
        )
        self.assertEqual(x.status_code, 200, x.json)
        self.assertEqual(x.json["reviews"][0]["choices"], [1500000, 5000000])
        k = x.json["key"]
        with self.http.get("/api/clip/" + k + "/1") as clip:
            self.assertTrue(clip.data.startswith(b"RIFF"))
        y = self.http.post(
            "/api/confirm",
            headers=self.headers,
            json=dict(key=k, values=[5000000, None], extra=[2]),
        )
        self.assertEqual(y.status_code, 200, y.json)
        g = next(p for p in self.http.get("/api/data").json if p["id"] == y.json["id"])
        self.assertEqual(g["rows"][0]["result"]["signals"][0]["amount_inr"], 5000000)
        self.assertIn(
            "fifteen", g["rows"][0]["result"]["signals"][0]["evidence"]["quote"]
        )
        self.assertTrue((server.runtime / "local" / k / "amounts.json").exists())

    def test_realtime_websocket(self):
        import socket, threading
        import uvicorn
        from a2wsgi import WSGIMiddleware
        from websockets.sync.client import connect
        import realtime

        workspace = WSGIMiddleware(server.app)

        async def asgi(scope, receive, send):
            path = scope.get("path", "")
            if scope["type"] == "websocket" and path == "/api/live":
                await realtime.serve(scope, receive, send, server.live_user)
            else:
                await workspace(scope, receive, send)

        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        srv = uvicorn.Server(uvicorn.Config(asgi, host="127.0.0.1", port=port, log_level="error"))
        thread = threading.Thread(target=srv.run, daemon=True)
        thread.start()
        try:
            for _ in range(50):
                if srv.started:
                    break
                time.sleep(0.05)
            with connect(f"ws://127.0.0.1:{port}/api/live") as ws:
                ws.send("")
                self.assertEqual(json.loads(ws.recv(timeout=5)), {"event": "ready"})
                realtime.publish("local", "upload", job="job-1", stage="Extracting")
                self.assertEqual(
                    json.loads(ws.recv(timeout=5)),
                    {"event": "upload", "job": "job-1", "stage": "Extracting"},
                )
                done = self.http.post("/api/done", headers=self.headers, json={"call": "C01", "index": 3})
                self.assertEqual(done.status_code, 200)
                self.assertEqual(json.loads(ws.recv(timeout=5)), {"event": "workspace"})
        finally:
            srv.should_exit = True
            thread.join(timeout=5)
