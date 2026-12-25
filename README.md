# Cambridge Wealth

Cambridge Wealth turns a counsellor's calls into goals, life events, objections and follow-ups, each backed by an exact quote. When an investor has a second call, it shows what changed. It reads transcripts and recordings.

- [DESIGN.md](DESIGN.md): how it works and two trade-offs
- [PRODUCT.md](PRODUCT.md): the five business questions
- [AI_USAGE.md](AI_USAGE.md): how AI was used
- [CLAUDE.md](CLAUDE.md): instructions for coding agents
- [docs/OPERATIONS.md](docs/OPERATIONS.md): full usage and configuration

## Setup

You need Python 3.11 or newer, Node 22.12 or newer, and FFmpeg on PATH for recordings.

```powershell
python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
Copy-Item .env.example .env
```

Add at least one model key to `.env`: `DEEPSEEK_API_KEY` (the default model), `GROQ_API_KEY` (Qwen, and needed for recordings) or `GEMINI_API_KEY`. Leave the Supabase values empty to run a local demo with the ten sample calls and no sign-in. Then start the app and open http://127.0.0.1:5178.

```powershell
python backend/server.py
```

Tests need no keys. The browser check needs Chrome.

```powershell
python -m unittest discover -s backend
python backend/review_ui.py
```

## Results

Two versions of the same pipeline ran on the ten supplied transcripts on 25 December 2026. Only the model differs. There are 36 labelled signals. DeepSeek figures are the mean of three runs, with the lowest and highest in brackets. Qwen has one scored run, for the reason below.

| | DeepSeek (`deepseek-chat`) | Qwen (`qwen/qwen3.8-27b`) |
| --- | ---: | ---: |
| Scored runs | 3 | 1 |
| Precision | **86.4%** (82.5–89.5) | **84.2%** |
| Recall | **93.5%** (91.7–94.4) | **88.9%** |
| F1 | **89.8%** (86.8–91.9) | **86.5%** |
| Strict F1 | **88.0%** (84.2–91.9) | **83.8%** |
| Labelled dates right | 22, 23, 24 of 25 | 22 of 25 |
| Labelled amounts right | 11, 12, 12 of 12 | 11 of 12 |

The scores and the predicted signals are in [`results/`](results). To repeat a run:

```powershell
python backend/engine.py backend/transcripts --version deepseek --out output-deepseek --labels backend/manual_labels
```

**Not every run finished.** The program rejects a call when the model's answer fails validation twice, and it stops there instead of saving something unchecked. This happened on C07, where Rohan asks "Can you guarantee me something like fifteen?":

- DeepSeek was rejected in 1 of 16 attempts. That ended one of its four runs.
- Qwen was rejected in 3 of 4 attempts. That ended two of its three runs, so its scores come from the only run that got through all ten calls.

Qwen on Groq's free plan is also limited to 8,000 tokens a minute, so a full run takes about eight minutes.

### Matching rule

A predicted signal counts as found when it has the same **type** and cites the same **turn** as a label. A follow-up must also have the same **owner**, because a promise given to the wrong person is wrong. Each prediction can match only one label.

- **Precision** is the share of predictions that match a label. **Recall** is the share of labels found. **F1** combines them.
- **Strict F1** also requires the owner, amount and date to be identical, including blanks. "2028" and "2028-01" do not match.
- Dates and amounts are counted over every label that has one, so a missed signal counts as a wrong date.
- Wording of summaries is not scored. The rule is `score()` in `backend/engine.py`.

## Three worst errors

1. **A whole call can be rejected (C07).** Rohan asks for a guaranteed return. The advice filter blocked Qwen's summary, and its second try failed too, so nothing from the call was saved. The counsellor sees an error and has to try again. The filter should stay strict, so the fix belongs in the prompt.
2. **A promise disappears (C07, turn 10).** Rohan says "My wife will join the next call." Both versions missed it in every scored run. Nothing on screen shows that a promise is missing, so the counsellor would not know to expect her.
3. **Family news is lost and routine news takes its place (C09).** Vikram says his daughter is expecting his first grandchild in February. Both versions missed it in every scored run. DeepSeek instead listed the payout of his redemption as two separate life events, every time.

A close fourth is a lost deadline (C10, turn 8). Meera's ₹80 lakh goal is due in 2028, a date set in an earlier call. DeepSeek dropped the year in two of three runs.

## What ten calls can't tell you

- **How it does on new calls.** The prompts were adjusted while looking at these ten calls, so the scores are optimistic. An [earlier version](holdout/README.md) was tested on ten unseen synthetic calls.
- **Which model is better.** One signal moves recall by almost 3 points. Finding 34 of 36 is consistent with a true rate anywhere from about 82% to 98%, which is wider than the gap between the versions.
- **How it does on rare types.** There are only 5 objections and 6 life events, so one mistake moves those by 17 to 20 points.
- **How it does on real speech.** The calls are synthetic, under a minute long and mostly English. Real calls are likely to be longer, with interruptions, noise and more Hindi or regional languages. These scores also start from clean transcripts, so they leave out transcription and speaker errors.
- **Whether the comparison between calls is right.** Only three investors have more than one call, and the changes have no labels. Quotes are checked, but the changes themselves are not scored.
- **Whether the labels are right.** One person labelled C03 to C10, so there is no measure of how often two people would agree.

## Tokens and cost per call

These are measured averages over the ten calls, retries included: three runs for DeepSeek and one pass for Qwen.

| | DeepSeek (`deepseek-chat`) | Qwen (`qwen/qwen3.8-27b`) |
| --- | ---: | ---: |
| Extract and recheck one call | 2,869 in, 445 out | 2,794 in, 746 out |
| Compare calls and write one brief | 1,788 in, 769 out | 1,802 in, 724 out |
| Cost of extraction | $0.0014 | $0.0052 |
| Cost of the brief | $0.0015 | $0.0043 |
| **Text model cost, call plus brief** | **$0.0029** | **$0.0096** |

Prices were checked on 25 December 2026: [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing) at $0.30 per million input tokens and $1.20 per million output tokens, and [Qwen on Groq](https://console.groq.com/docs/models) at $0.80 and $4.00. The DeepSeek figures use its peak price and ignore its cache discount. Off-peak costs half. DeepSeek currently serves `deepseek-chat` with its Flash model.

A recording adds Whisper at $0.111 per audio hour, or about $0.002 per minute. For the one-minute sample calls, a recording with extraction and a brief costs about $0.0047 with DeepSeek and $0.0114 with Qwen. The app writes a brief only from an investor's second call onwards. Longer calls use more tokens, and later briefs grow with the investor's history.

## Data

Everything supplied here is synthetic. No real investor or call is represented.

- `backend/transcripts/`: ten calls with six investors, written to imitate automatic speech recognition.
- `backend/labels/`: C01 and C02, the two example labels supplied with the assignment.
- `backend/manual_labels/`: the same two, plus the labels written for C03 to C10. Used only for scoring.
- `backend/schema.json`: the output shape for one call. The one added field, `id`, is explained in [DESIGN.md](DESIGN.md).

## Deployment

Vercel builds the Vite app from `frontend/`. Set `VITE_API_ORIGIN` to the Render HTTPS origin before building. Render builds the Dockerfile in `backend/`. Set `FRONTEND_ORIGINS` to the allowed Vercel HTTPS origins separated by spaces. The app sends uploads directly to Render. Configure the runtime keys from `.env.example` except the Supabase management token, which the local setup script uses.

Supabase stores call records and saved comparisons in its database, and keeps evidence audio, amount labels and draft reviews in the private `cambridge-artifacts` bucket. Apply `backend/schema.sql` when setting up a new Supabase project. Render's filesystem is used for temporary processing. Monitor `/healthz` directly on the Render service.
