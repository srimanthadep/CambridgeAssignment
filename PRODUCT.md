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

Budget **about $30/month in API usage ($0.015 per call)** for one illustrative Qwen and Whisper scenario. Assume 2,000 five-minute recordings and an average of 4,000 input and 600 output tokens per call across extraction and brief generation. At $0.111 per audio hour, transcription is about $18.50. At $0.80 per million input tokens and $4 per million output tokens, Qwen is about $11.20. These are planning assumptions. The prototype did not capture actual per-call token counts. Hosting, storage, retries, taxes and human review are separate. [Groq model rates](https://console.groq.com/docs/models)

At that volume, move uploads into a retryable background queue, reuse briefs until the evidence changes, and log audio minutes, tokens and retry costs per job. Establish access and retention rules before collecting real recordings at scale.
