# AI usage

**Delegated.** I used Codex to implement the Python pipeline, browser interface and deployment setup, and to run build and browser checks. At runtime, Gemini or Qwen extracts and summarizes call content. Python checks the schema and source quotes, normalizes supported values and scores predictions against the reference labels.

**One AI mistake and how it was caught.** On holdout call H05, Gemini Flash Preview changed a rupee symbol to a nonbreaking hyphen in an evidence quote. The verbatim check caught the mismatch, and the result still failed after the retry. The archived score counts all three reference signals from that call as misses. [Holdout evaluation](holdout/README.md)

**One thing done by hand.** I reviewed the running interface, captured screenshots of real layout problems and specified corrections. In one review, I identified an evidence card that crammed the quote and audio into a narrow right-hand column and asked for a redesign that used the full card width.

**Label provenance.** Reference labels are under `backend/manual_labels/`. This checkout began with the labels already on disk, so its Git history cannot establish that C03–C10 were written by hand or committed before tuning. The highest early Python result was in-sample. The separate synthetic holdout is the better comparison for unseen phrasing.
