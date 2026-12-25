# Cambridge Wealth

Cambridge Wealth is a local counsellor workspace with a Python extraction pipeline. The supplied folders and schema are preserved.

## Quick start

Use Python 3.11 or newer, Node 22.12+ and FFmpeg on PATH.

```powershell
python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
python backend/server.py
```

Open http://127.0.0.1:5178 and sign in with your username and password. An empty account can optionally import the ten synthetic calls from the dashboard. Use Investors to open a brief. Click the turn number to expand a verbatim excerpt. Use Calls for full transcripts and individual JSON downloads. Follow-ups has filters for outstanding, overdue, owner, review and completed items. N opens a call, D goes home and Ctrl+K searches investors.

## Batch extraction

```powershell
python backend/engine.py backend/transcripts --version deepseek --out output-deepseek --labels backend/manual_labels
python backend/engine.py backend/transcripts --version qwen --out output-qwen --labels backend/manual_labels
python -m unittest discover -s backend -v
```

Use a separate, empty destination for each run. The CLI accepts one UTF-8 JSON transcript per file matching the supplied examples. It sorts calls chronologically, uses prior calls for the same investor only and writes one schema-conforming file per call plus briefs/<investor_id>.json. It also writes report.json with the tokens used per call, retries included, and the score when --labels is given. Labels are read only after extraction finishes. File IDs support letters, digits, underscores and hyphens. Invalid inputs fail with a nonzero exit. Earlier successful call files may remain after a failed batch.

The web uploader also takes UTF-8 TXT with one speaker per line, preferably prefixed with Investor: or Counsellor:. Select an existing investor to attach a new call. JSON uploads use the embedded identity, date and turns. Audio uses Groq Whisper large-v3 and FFmpeg, capped at 25 MB. DeepSeek, Gemini and Qwen generate call summaries, with DeepSeek as the default. Audio transcription uses Groq with any of them.

## Configuration

Copy .env.example to .env only on a new installation. Keep server keys private. GROQ_API_KEY powers audio and Qwen. GEMINI_API_KEY powers Flash. DEEPSEEK_API_KEY powers DeepSeek, the default model. Override model IDs with DEEPSEEK_MODEL, GEMINI_MODEL and QWEN_MODEL if your account requires it. Check [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) and [Groq limits](https://console.groq.com/docs/rate-limits) before running evaluations. Provider quotas and data policies depend on your account.

For a new Supabase instance, set SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN and run python backend/setup_supabase.py. The script applies backend/schema.sql and saves the anonymous and service role keys in the local environment file. Keep the service role key on the server. Provision accounts with the Supabase Auth admin API, set the lowercase username in the account's app metadata, and register the username, Auth user ID and email in cambridge_usernames. The server privately resolves the username and exchanges credentials with Supabase Auth. The browser receives the resulting session. Row-level security limits call access to the account. Without a configured project and public key the local demo uses SQLite. Keep this development server on localhost and use synthetic data in demo mode.

## Evidence and review

- Call JSON contains the supplied schema fields plus a permanent `id` on each signal, assigned after extraction. Validation checks Draft 2020-12, call identity, dates, integer amounts and a nonempty case-sensitive substring at the cited turn. Invalid model content is retried once and then rejected. Transport errors and quota failures surface separately. No silent substitution of another extraction version.
- When a second or later call is saved, the server compares that investor's calls in the background and saves the result in the recall_briefs table. Opening Changes only reads it. It is replaced when another call is saved or someone chooses Regenerate brief. A failed comparison is tried once more, then Changes offers Compare calls. The model chosen for the call reads the investor's call history and writes the overview and changes, identifies the current signals, and proposes evidence-backed updates to promises. Python validates the quotes, combines the model output with the associated records, and applies completion marked by the user. A promise the model considers likely done stays outstanding until someone marks it done. Edits keep the saved comparison and mark it as edited since. Deleting a call removes the statements that cite it, and deleting an investor removes the comparison.
- When the model identifies a verbatim amount or date phrase, Python checks the source turn and uses its deterministic parser when supported. Context-dependent values can come from the model. Unresolved values can remain null. Evidence checks establish that a quotation exists, while interpretation still needs review.
- Demo call summaries come from the previously validated Gemini run. For any other call saved under the retired rules extractor, open Calls and choose Generate call summary to replace it with a Gemini or Qwen result. Historical benchmark files preserve the earlier experiments.
- Audio turns are timestamped segments. The model infers each speaker from the dialogue, and the transcript labels those as inferred. Unclear speakers stay unknown. Playback includes about 350 ms of surrounding audio on each side. All detected amounts require a decision even if transcription confidence appears high. Similar teen and tens options are heuristic alternatives. Verify against the clip, enter whole rupees or choose Unsure. A missed mention can be flagged from the full transcript for the training log. Manually flagged mentions do not create new financial goals.
- Signed-in workspaces store audio in a private Supabase Storage bucket. The local demo uses .runtime/<account>/<recording UUID>/<turn>.wav. Each amount label in amounts.json points to its turn. Multiple mentions can share a clip. Corrections preserve original evidence and update linked numeric fields. Unconfirmed values are null. This is segment-level evidence, without guaranteed speaker identification or word-level alignment. Abandoned drafts can leave stored files. No model training runs automatically.
- This prototype has no automatic retention purge, encryption of local clips, or regulatory review. Use authorised recordings only. Decide retention, consent for training, access control and provider data handling before processing real investor material. Model summaries are descriptive and filtered for common recommendation and guaranteed-return language. Human review remains necessary.

## Evaluation

The scorer in backend/engine.py covers only the supplied synthetic calls. Manual labels enter the scorer after inference. Detection pairs one prediction to one reference by type and evidence turn, and a follow-up must also have the same owner. Strict matches additionally require exact subject, whole rupees and timeframe. F1 is twice matches divided by the sum of prediction and reference counts. Exact call accuracy is the share of calls with every signal strictly matched and no extra predictions. Field counts cover every reference signal with a value in that field, so a missed signal counts against them. Text similarity, unmentioned signals, speaker quality and transcription accuracy are outside the metric. Use a separate held-out set to estimate generalisation. The results/ folder holds the runs reported in the README. The older results in benchmark.json and holdout/ predate this workflow.

## Speed and saving

Edits appear at once and save in the background, one at a time and in order. A lost connection is retried twice. A refused edit is put back on screen with a message. The browser warns before closing while something is unsaved. Investor data is cached in sessionStorage for that tab only and cleared on sign-out. The server trusts a verified sign-in for up to 60 seconds. Running comparisons are tracked in memory, which assumes one server worker.
