from contextlib import closing
import base64, unittest, io, os, tempfile, wave, json, sqlite3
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
            dict(turn=second["turn"], quote=second_text, subject="counsellor", summary="Call the investor",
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
            db.execute("create table briefs(id text primary key,data text)")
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
        def item(turn, quote, subject, summary):
            return dict(turn=turn, quote=quote, subject=subject, summary=summary, amount_inr=None, timeframe=None)
        result = dict(
            events=[dict(item(1, "My son just started high school.", "son", "Son started high school"), category="education_start",
                         impact="Starts the funding timeline")],
            actions=[
                item(2, "I'll send the statement on 5 September.", "investor", "Send statement"),
                item(2, "Call me after that.", "counsellor", "Call after receipt"),
            ],
            resolved_objections=[],
        )
        with patch("engine.model_json", side_effect=lambda p, v, check, schema: check(deepcopy(result))):
            reviewed = server.review_signals(call, [], "qwen")
            self.assertEqual([s["timeframe"] for s in reviewed], ["2026-08", "2026-09-05", "2026-09-05"])
            self.assertEqual([s["subject"] for s in reviewed], ["son", "investor", "counsellor"])
            self.assertEqual(reviewed[2]["evidence"], dict(turn=2, quote="Call me after that."))
            for quote in ("Call me after this.", None):
                result["actions"][1]["quote"] = quote
                with self.assertRaises((ValueError, ValidationError)):
                    server.review_signals(call, [], "qwen")
            result["actions"][1].update(quote="Call me after that.", offer_turn=1, offer_quote="My son")
            self.assertEqual(
                server.review_signals(call, [], "qwen")[2]["evidence"], dict(turn=1, quote="My son")
            )
            # The promise can be the reply to a request, but only with that reply's own words.
            result["actions"] = [dict(item(1, "My son", "investor", "Send statement"), offer_turn=2,
                                      offer_quote="I'll send the statement on 5 September.")]
            self.assertEqual(server.review_signals(call, [], "qwen")[1]["evidence"],
                             dict(turn=2, quote="I'll send the statement on 5 September."))
            result["actions"][0]["offer_quote"] = "My son"
            with self.assertRaises(ValueError):
                server.review_signals(call, [], "qwen")
            result["actions"] = []
            result["events"][0]["turn"] = 99
            with self.assertRaises(ValueError):
                server.review_signals(call, [], "qwen")

    def test_audio_keeps_inferred_speakers(self):
        texts = ["How are you?", "Fine.", "I need 17 lakh.", "I'll call you."]
        call = dict(call_id="A", investor_id="I", investor_name="Test", date="2027-01-01", turns=[
            dict(turn=i, text=t, speaker="unknown", start=i - 1, end=i) for i, t in enumerate(texts, 1)
        ])
        prompts = []

        def fake_model(prompt, version, check, output_schema=None):
            prompts.append(prompt)
            if "resolved_objections" in prompt:
                return check(dict(events=[], resolved_objections=[], actions=[
                    dict(turn=3, quote="I'll call you.", subject="counsellor", summary="Call the investor",
                         timeframe=None, amount_inr=None)
                ]))
            return check(dict(call_id="A", signals=[],
                              speakers=["counsellor", "investor", "investor", "unknown"]))

        with patch("engine.model_json", side_effect=fake_model):
            row = extract(call, [], "qwen", audio=True)
        self.assertEqual(
            [(t["speaker"], t.get("speaker_inferred"), t["text"]) for t in row["call"]["turns"]],
            [("counsellor", True, "How are you?"), ("investor", True, "Fine. I need 17 lakh."),
             ("unknown", None, "I'll call you.")],
        )
        self.assertIn('"speaker_inferred": true', prompts[1])
        self.assertTrue(row["result"]["signals"][0]["id"])

    def test_follow_ups_keep_their_identity(self):
        def signal(summary, **extra):
            return dict(type="follow_up", subject="counsellor", summary=summary, amount_inr=None,
                        timeframe=None, evidence=dict(turn=1, quote="I'll call and write."), **extra)
        # Saved before IDs existed: completion is a position.
        row = dict(
            call=dict(call_id="L1", investor_id="L", investor_name="Legacy", date="2027-01-01",
                      turns=[dict(turn=1, speaker="counsellor", text="I'll call and write.")]),
            result=dict(call_id="L1", signals=[signal("Call"), signal("Write")]),
            version="qwen", model="qwen", done=[1], reviews=[],
        )
        server.put(row)

        def tasks():
            person = next(p for p in self.http.get("/api/data").json if p["id"] == "L")
            return {t["summary"]: t for t in person["tasks"]}

        def post(path, **body):
            return self.http.post("/api/" + path, headers=self.headers, json=dict(body, call="L1")).status_code

        first = tasks()
        self.assertEqual([first["Call"]["status"], first["Write"]["status"]], ["Open", "Done"])
        for _ in range(2):  # A retry must not reverse the first request.
            self.assertEqual(post("done", id=first["Call"]["id"], done=True), 200)
            self.assertEqual(tasks()["Call"]["status"], "Done")
        self.assertEqual(post("done", id=first["Call"]["id"], done=False), 200)
        edited = signal("Write a letter")
        self.assertEqual(post("manage", action="edit_signal", signal_id=first["Write"]["id"], signal=edited), 200)
        self.assertEqual(post("manage", action="delete_signal", signal_id=first["Call"]["id"]), 200)
        left = tasks()
        self.assertEqual(list(left), ["Write a letter"])
        self.assertEqual(left["Write a letter"]["id"], first["Write"]["id"])
        self.assertEqual(left["Write a letter"]["status"], "Done")
        self.assertEqual(post("done", id=first["Call"]["id"], done=True), 404)
        self.assertEqual(post("done", index=0), 400)

        # Regeneration finds two promises like the completed one, so neither is assumed complete.
        fresh = deepcopy(row)
        fresh["result"]["signals"] = [signal("Call", id="n1"), signal("Write", id="n2")]
        for found, done in ((fresh["result"]["signals"], []), ([signal("Write", id="n3")], ["n3"])):
            fresh.update(done=[], reviews=[])
            fresh["result"]["signals"] = found
            with patch("server.extract", return_value=deepcopy(fresh)):
                before = deepcopy(next(r for r in server.records() if r["call"]["call_id"] == "L1"))
                self.assertEqual(post("reprocess", version="qwen"), 200)
            saved = next(r for r in server.records() if r["call"]["call_id"] == "L1")
            self.assertEqual(saved["done"], done)
            server.put(before, update=True)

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
            evidence["quote"] = t["text"]
            del evidence["quote"]
            with self.assertRaisesRegex(ValueError, "word for word"):
                generate_brief([r], "qwen")
            evidence["quote"] = t["text"]
            follow_up = next(s for s in r["result"]["signals"] if s["type"] == "follow_up")
            payload["current"] = [dict(call=r["call"]["call_id"], id=follow_up["id"])]
            with self.assertRaisesRegex(ValueError, "omit follow_up"):
                generate_brief([r], "qwen")
            payload["current"] = []
            payload["task_updates"] = [
                dict(
                    call=r["call"]["call_id"],
                    id=follow_up["id"],
                    status="Check completion",
                    evidence=dict(
                        call=r["call"]["call_id"],
                        **follow_up["evidence"],
                    ),
                )
            ]
            # The update cites the promise itself, so the brief survives and the promise stays open.
            result = generate_brief([r], "qwen")
            self.assertEqual(result["task_updates"], [])
            view = grouped([r], lambda history: result)[0]
            self.assertEqual({t["status"] for t in view["tasks"]}, {"Open"})

        c1, c2 = server.samples[0], server.samples[4]
        def cite(alias, row, turn):
            text = next(t["text"] for t in row["call"]["turns"] if t["turn"] == turn)
            return dict(call=alias, turn=turn, quote=text)

        alias_payload = dict(
            overview=[dict(summary="Plan updated", evidence=cite("call_2", c2, 4))],
            changes=[
                dict(
                    summary="Budget raised",
                    evidence=cite("call_2", c2, 4),
                    before=cite("call_1", c1, 4),
                )
            ],
            current=["S1"],
            task_updates=[
                dict(id="F1", status="Likely done", evidence=cite("call_2", c2, 1))
            ],
        )
        with patch(
            "engine.model_json",
            side_effect=lambda prompt, version, check: check(deepcopy(alias_payload)),
        ):
            mapped = generate_brief([c1, c2], "deepseek")
            self.assertEqual(mapped["changes"][0]["evidence"]["call"], c2["call"]["call_id"])
            self.assertEqual(mapped["changes"][0]["before"]["call"], c1["call"]["call_id"])
            self.assertEqual(mapped["current"][0]["call"], c1["call"]["call_id"])
            self.assertEqual(mapped["task_updates"][0]["call"], c1["call"]["call_id"])

            alias_payload["changes"][0]["label"] = "Goal amount"
            alias_payload["changes"][0]["before_value"] = "₹50,00,000"
            alias_payload["changes"][0]["after_value"] = "₹80,00,000"
            # Bad updates beside a good one are dropped individually.
            good = alias_payload["task_updates"][0]
            alias_payload["task_updates"] = [
                dict(good, evidence=dict(good["evidence"], quote="Not said")), dict(good, id="F99"),
                dict(good, status="Finished"), "F1", good, dict(good, status="Missed"),
            ]
            kept = generate_brief([c1, c2], "deepseek")["task_updates"]
            self.assertEqual([u["status"] for u in kept], ["Likely done"])
            rich = grouped([c1, c2], lambda history: generate_brief([c1, c2], "deepseek"))[0]
            self.assertEqual(rich["changes"][0]["label"], "Goal amount")
            self.assertEqual(rich["changes"][0]["before_value"], "₹50,00,000")
            self.assertEqual(rich["changes"][0]["after_value"], "₹80,00,000")

            # The prompt suggests replacements, but every blocked phrase must still be rejected in every field.
            for phrase in ("guaranteed", "assured return", "recommend investing", "should invest", "will earn"):
                for field in ("summary", "label", "before_value", "after_value"):
                    original = alias_payload["changes"][0][field]
                    alias_payload["changes"][0][field] = f"Not {phrase}"
                    with self.subTest(phrase=phrase, field=field), self.assertRaisesRegex(ValueError, f"advice or assurance: '{phrase}'"):
                        generate_brief([c1, c2], "deepseek")
                    alias_payload["changes"][0][field] = original
            generate_brief([c1, c2], "deepseek")

    def test_changes_are_compared_once_per_new_call(self):
        prompts, broken = [], []

        def fake_model(prompt, version, check, output_schema=None):
            if "Current call: " in prompt:
                return check(upload_fixture(prompt))
            prompts.append(prompt)
            if broken:
                raise broken.pop()
            calls = json.loads(prompt.split("Data: ", 1)[1])["calls"]
            cite = lambda c: dict(call=c["id"], turn=1, quote=c["turns"][0]["text"])
            return check(dict(
                overview=[dict(summary="Call", evidence=cite(c)) for c in calls],
                changes=[dict(summary="Budget changed", evidence=cite(b), before=cite(a)) for a, b in zip(calls, calls[1:])],
                current=["S1"], task_updates=[],
            ))

        def upload(date, words, **more):
            saved = self.http.post("/api/upload", headers=self.headers, data=dict(
                name="Auto Compare", date=date, version="deepseek",
                file=(io.BytesIO(f"Investor: {words}\nCounsellor: Call soon.".encode()), "c.txt"), **more))
            self.assertEqual(saved.status_code, 200, saved.json)
            return saved.json

        def person():
            for _ in range(200):
                found = next(p for p in self.http.get("/api/data").json if p["id"] == iid)
                if not found["comparing"]:
                    return found
                time.sleep(0.02)
            self.fail("The comparison never finished")

        def manage(**body):
            self.assertEqual(self.http.post("/api/manage", headers=self.headers, json=body).status_code, 200)

        with patch("engine.model_json", side_effect=fake_model):
            first = upload("2027-01-01", "I need 17 lakh.")
            iid = first["id"]
            self.assertFalse(person()["brief_ready"])
            self.assertEqual(len(prompts), 0)
            # The first answer is unusable, so the server asks again by itself.
            broken.append(ValueError("Model failed validation twice."))
            upload("2027-02-01", "Now thirty lakh.", id=iid)
            self.assertEqual((len(person()["changes"]), len(prompts)), (1, 2))
            # Reading and editing never start another comparison.
            manage(action="rename_investor", id=iid, name="Renamed")
            self.assertFalse(person()["brief_outdated"])
            signal = person()["rows"][0]["result"]["signals"][0]
            manage(action="edit_signal", call=first["call"], signal_id=signal["id"], signal=dict(signal, amount_inr=5))
            edited = person()
            self.assertEqual((len(edited["changes"]), edited["brief_outdated"], len(prompts)), (1, True, 2))
            self.assertEqual(edited["current"][0]["amount_inr"], 5)
            # A new call replaces the saved comparison.
            upload("2027-03-01", "Back to fifteen lakhs.", id=iid)
            latest = person()
            self.assertEqual((len(latest["changes"]), latest["brief_outdated"], len(prompts)), (2, False, 3))
            # Deleting a call removes what cites it from storage too.
            manage(action="delete_call", call=first["call"])
            self.assertEqual((len(person()["changes"]), len(person()["overview"]), len(prompts)), (1, 2, 3))
            self.assertNotIn(first["call"], json.dumps(server.saved_briefs({})[iid]["value"]))
            # Two calls saved close together: the second waits, then the result covers both.
            with server.app.test_request_context():
                server.g.user = "local"
                turn = server.compare_lock(iid)
            turn.acquire()
            upload("2027-04-01", "Now thirty lakh.", id=iid)
            self.assertTrue(next(p for p in self.http.get("/api/data").json if p["id"] == iid)["comparing"])
            turn.release()
            for _ in range(200):
                if len(server.saved_briefs({})[iid]["calls"]) == 3 and len(prompts) == 4:
                    break
                time.sleep(0.02)
            self.assertEqual(len(person()["changes"]), 2)
            manage(action="delete_investor", id=iid)
            self.assertEqual(server.saved_briefs({}), {})

    def test_deletes_stay_deleted(self):
        def manage(**body):
            return self.http.post("/api/manage", headers=self.headers, json=body).status_code
        ids = lambda: {r["call"]["call_id"] for p in self.http.get("/api/data").json for r in p["rows"]}
        everyone = ids()
        # A blank ID must match nothing, never everything.
        for action in ("delete_call", "delete_investor"):
            self.assertEqual(manage(action=action, call="", id=""), 404)
        self.assertEqual(ids(), everyone)
        self.assertEqual(manage(action="delete_call", call="C01"), 200)
        self.assertEqual(ids(), everyone - {"C01"})
        self.assertEqual(manage(action="delete_call", call="C01"), 404)
        vikram = {r["call"]["call_id"] for r in server.samples if r["call"]["investor_id"] == "INV-05"}
        self.assertEqual(manage(action="delete_investor", id="INV-05"), 200)
        self.assertEqual(ids(), everyone - {"C01"} - vikram)
        server.put(deepcopy(server.sample_by_id["C01"]))
        self.assertEqual(ids(), everyone - vikram)
        # A rejected edit must not leak into the shared samples.
        signal = server.sample_by_id["C02"]["result"]["signals"][0]
        self.assertEqual(manage(action="edit_signal", call="C02", signal_id=signal["id"],
                                signal=dict(signal, summary="Changed", evidence=dict(turn=1, quote="Not said"))), 400)
        self.assertNotIn("Changed", json.dumps(self.http.get("/api/data").json))

    def test_supabase_round_trips_are_saved(self):
        store = server.Artifacts(self.temp.name, "owner", "https://example.test", "key")
        with patch("artifacts.supabase") as web:
            store.delete([str(n) for n in range(1500)])
            self.assertEqual(web.delete.call_count, 2)
        token = lambda exp: "Bearer x." + base64.urlsafe_b64encode(json.dumps({"exp": exp}).encode()).decode().rstrip("=") + ".y"
        user = Mock(ok=True, json=lambda: dict(id="00000000-0000-0000-0000-000000000001", app_metadata=dict(username="a")))
        with patch.object(server, "url", "https://example.test"), patch("server.supabase") as web, server.app.test_request_context():
            web.get.return_value = user
            server.g.headers = {}
            for exp, calls in ((time.time() + 900, 1), (time.time() - 1, 2)):
                web.get.reset_mock()
                for _ in range(2):
                    server.signed_in_user(token(exp))
                self.assertEqual(web.get.call_count, calls)
            web.get.return_value = Mock(ok=False)
            with self.assertRaises(server.HTTPException):
                server.signed_in_user(token(time.time() + 901))

    def test_amount_review_requires_a_money_cue(self):
        record = dict(call=dict(turns=[
            dict(turn=9, text="Good. Shall we begin with a monthly amount?"),
            dict(turn=10, text="I can invest fifteen lakhs."),
            dict(turn=11, text="It was ... lakhs."),
            dict(turn=12, text="I'll show you what the difference is in rupees."),
            dict(turn=13, text="So, roughly a crore from your side."),
            dict(turn=14, text="It was ... rupees."),
            dict(turn=15, text="Tell me the figure in lakhs."),
            dict(turn=16, text="Three quarters of a crore."),
        ]), result=dict(signals=[]))
        reviews = server.review_items(record)
        self.assertEqual([a["turn"] for a in reviews], [10, 11, 13, 14, 16])
        self.assertEqual(reviews[2]["choices"], [10000000])
        self.assertEqual([r["label"] for r in reviews[3:]], ["Unclear", "Unclear"])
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
        self.assertEqual([v[0] for v in amounts("half a crore, or a lakh")], [5000000, 100000])
        self.assertEqual(amounts("a crore and a half, not a rupee more"), [])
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
                "/api/done", headers=self.headers, json=dict(p["tasks"][0], done=True)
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
                done = self.http.post("/api/done", headers=self.headers, json={"call": "C01", "id": "s3", "done": True})
                self.assertEqual(done.status_code, 200)
                self.assertEqual(json.loads(ws.recv(timeout=5)), {"event": "workspace"})
        finally:
            srv.should_exit = True
            thread.join(timeout=5)
