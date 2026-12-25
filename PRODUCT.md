# Cambridge Wealth product note

## 1. What should counsellors get first?

Pilot the internal two-minute brief with a small group of counsellors. Put open promises, owners and due dates first, then show material changes, goals and concerns. Offer the source quote and audio clip beside the relevant item. Hold back investor-facing summaries, automated follow-ups and fund recommendations until the team has reviewed enough real calls to understand failure patterns.

## 2. Which errors matter most?

A wrong amount, recipient, deadline or promise owner can lead to a broken commitment or an inappropriate conversation. A promise falsely marked complete is especially costly because it disappears from the follow-up queue. Counsellors can live with a missing low-priority life detail, a broad description or a clearly marked unknown. An unverified number should stay unresolved until someone checks it.

## 3. What would show that it works after a month?

Track the **share of eligible repeat calls where the counsellor opened the brief and reported being ready within two minutes without a material correction**. Use all eligible repeat calls as the denominator and aim for at least 80% in the pilot. Pause the pilot if a wrong amount, owner or deadline reaches an investor from the brief. Review the evidence and understand how the error escaped before resuming.

## 4. What must a person check before anything reaches an investor?

Check the investor identity, amounts, dates, goal details and every commitment and owner against the original call. Listen to the clip if the transcript leaves an amount or speaker unclear. Resolve discrepancies with the investor as needed and approve the outgoing wording. Any investment recommendation must go through the firm's suitability and compliance process.

## 5. What would 2,000 calls per month cost?

Budget **about $30/month in API usage ($0.015 per call)** with DeepSeek, or about $50 with Qwen. This assumes 2,000 five-minute recordings, each followed by a new comparison with that investor's earlier calls.

| | DeepSeek | Qwen |
| --- | ---: | ---: |
| Transcription, 167 hours at $0.111 | $18.50 | $18.50 |
| Extraction and brief | $10 | $30 |
| **Total** | **about $29** | **about $48** |

The [README](README.md#tokens-and-cost-per-call) has the tokens we measured on the sample calls, which last under a minute. For five-minute calls we scaled those up to 9,100 input and 1,900 output tokens per call. That is an estimate, to be replaced with measurements from the pilot. DeepSeek is priced at its peak rate. Hosting, storage, taxes and human review are separate, and review time will cost far more than the models.

Uploads already run in the background, and a saved comparison is reused until a new call arrives. At this volume, move uploads from server memory into a durable queue so a restart cannot lose one, and log audio minutes, tokens and retries for each job. Also use a paid Groq plan, because the free one allows only 8,000 Qwen tokens a minute. Establish access and retention rules before collecting real recordings at scale.
