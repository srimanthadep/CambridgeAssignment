# Cambridge Wealth design

## How it works

Run `python backend/engine.py backend/transcripts --version deepseek --out output-deepseek` to write one JSON file per call and a brief per investor. The same pipeline powers the web app. It processes calls in date order and passes earlier calls for the same investor as context. DeepSeek (the default), Qwen or Gemini extracts goals, life events, objections and follow-ups. A second request rechecks life events, resolved objections and promises against the full transcript. Text uploads go straight to extraction. Audio uploads first go through FFmpeg and Groq Whisper, which supplies timestamped segments for playable evidence.

Python validates each extraction against `backend/schema.json` and checks that each evidence quote, which the model must copy itself, appears verbatim in its cited turn. We added one optional field to the schema: an `id` on each signal, assigned after extraction. Without it, marking a promise done or editing a signal could reach the wrong one after another signal is removed. It normalizes supported amounts to whole rupees and relative dates against the call date. Invalid model output receives one correction attempt. If it still fails, the call produces an explicit error. The brief shows current facts, changes across calls and open promises with their owners. Each item links to its call and turn. Ambiguous amounts can stay unresolved.

The brief, including the changes between calls, is written once in the background when an investor's second or later call is saved. Opening it only reads the stored result, so it costs no tokens. Only a new call or an explicit Regenerate replaces it. Edits keep it and mark it as edited since, and deleting a call removes the statements that cite it.

Vercel serves the React interface, and Render runs the Flask API. Supabase Auth identifies the counsellor. Row-level security scopes saved calls and briefs to their owner. A private Supabase Storage bucket holds clips, amount labels and draft reviews. The browser shows edits at once, saves them in the background, and puts them back with a message if the save fails. The [operations guide](docs/OPERATIONS.md) covers setup and testing. The [README](README.md#results) has the current results and worst errors. The [holdout evaluation](holdout/README.md) records an earlier version on unseen calls.

## Two trade-offs

1. **Require exact evidence, even when it costs recall.** A plausible paraphrase can be useful, but it cannot serve as a quote. In one holdout call, Gemini changed a currency symbol and the validator withheld the extraction after the retry. The counsellor can inspect the original transcript when extraction fails.
2. **Ask for a human decision on detected audio amounts.** Speech recognition can mishear ₹15 lakh as ₹50 lakh with little visible hesitation. Replaying the cited segment and confirming, correcting or marking the value unsure adds a review step. It prevents an unverified figure from silently becoming a confirmed fact and preserves the original evidence for later inspection.
