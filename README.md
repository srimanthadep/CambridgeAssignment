# Starter data

Everything here is synthetic. No real investor or call is represented.

- `backend/transcripts/C01.json` to `C10.json`: ten calls with six investors. Some investors appear more than once.
- `backend/labels/C01.json`, `backend/labels/C02.json`: two calls labelled by us, as a guide to the format and the level of detail.
- `backend/schema.json`: the output shape for one call. You may add fields. If you do, say why in DESIGN.md.

The transcripts imitate automatic speech recognition, so expect the errors that come with it.

Signal types:
- `goal`: something the investor wants money to do
- `life_event`: a change in the investor's life, or their close family's, that affects their finances
- `objection`: a worry or reason for not going ahead
- `follow_up`: something either side agreed to do

## Cambridge Wealth application

See [DESIGN.md](DESIGN.md) for the architecture and trade-offs, [PRODUCT.md](PRODUCT.md) for the five business questions, and [AI_USAGE.md](AI_USAGE.md) for how AI was used. The [operations guide](docs/OPERATIONS.md) covers installation, usage and evaluation.

```powershell
python backend/engine.py backend/transcripts --version qwen --out output-qwen
npm --prefix frontend run build
python backend/server.py
```

Open [Cambridge Wealth](http://127.0.0.1:5178). After sign-in, choose **Import 10 sample calls** in an empty workspace. Run `python backend/review_ui.py` for isolated browser checks with Chrome installed. Use `python -m unittest discover -s backend -v` for backend checks.


## Deployment

Vercel builds the Vite app from `frontend/`. Set `VITE_API_ORIGIN` to the Render HTTPS origin before building. Render builds the Dockerfile in `backend/`. Set `FRONTEND_ORIGINS` to the allowed Vercel HTTPS origins separated by spaces. The app sends uploads directly to Render. Configure the runtime keys from `.env.example` except the Supabase management token, which the local setup script uses.

Supabase stores call records and saved comparisons in its database, and keeps evidence audio, amount labels and draft reviews in the private `cambridge-artifacts` bucket. Apply `backend/schema.sql` when setting up a new Supabase project. Render's filesystem is used for temporary processing and evaluation caches. Monitor `/healthz` directly on the Render service.
