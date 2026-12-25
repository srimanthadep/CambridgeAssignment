# Cambridge Wealth

Turns counsellor calls (transcripts or recordings) into goals, life events, objections and follow-ups, each with a quote, and compares an investor's calls over time. Read `DESIGN.md` for the reasoning and `docs/OPERATIONS.md` for running it.

## Commands

```powershell
python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
python backend/server.py                      # http://127.0.0.1:5178, serves frontend/dist
python -m unittest discover -s backend        # no network or keys needed
python backend/review_ui.py                   # browser checks, needs Chrome and a fresh build
python backend/engine.py backend/transcripts --version deepseek --out output-deepseek --labels backend/manual_labels
```

The last command calls a paid API. Restart the server after changing Python. Rebuild after changing the frontend.

## Where things are

- `backend/signals.py`: models, amount and date parsing, evidence checks.
- `backend/engine.py`: prompts, extraction, review pass, briefs, scoring, batch command.
- `backend/server.py`: Flask API and storage (Supabase when configured, otherwise SQLite in `.runtime/`).
- `backend/bridge.py`, `backend/mcp_auth.py`: MCP tools and their OAuth, which call the same API.
- `frontend/main.jsx`: the whole interface. `frontend/review.cjs`: its browser checks.

## Rules

- Every signal needs a quote that appears word for word in its cited turn. Never loosen this check to make a run pass.
- Do not weaken the advice and guarantee filter (`no_advice` in `engine.py` and the matching check in `signals.py`). Change the prompt instead.
- A person confirms every amount heard in a recording. The model only suggests that a promise is done. A person marks it.
- Labels are for scoring only. Never put them, call IDs or investor names in a prompt or a rule.
- The comparison between calls runs when a second or later call is saved. Opening a page must never start a model request.
- `applyEdit` in `main.jsx` predicts what `/api/manage` and `/api/done` will return. Change both together.
- `backend/schema.sql` is the database. A new table needs row-level security limited to its owner.
- Never print or commit `.env` values. Do not commit recordings (`C01-C10-audio/`) or real investor data.

## Working style

- Make the smallest complete change and reuse what is already here. Add a dependency only when a few lines cannot do the job.
- New logic gets a test in `backend/test_recall.py`. A visible change gets a check in `frontend/review.cjs`.
- Run the backend tests, the build and the browser checks before calling work done, and report failures as they are.
- Report scores with the model, the date and the number of runs. The ten supplied calls are in-sample.
- Commit or push only when asked.
