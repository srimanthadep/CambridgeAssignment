# Synthetic holdout evaluation

These recorded results use the earlier extraction pipeline. The current app uses DeepSeek, Qwen or Gemini for all summaries and omits the retired Python rules extractor. The project [README](../README.md#results) has current results on the ten supplied calls.

This run uses ten new text conversations across eight synthetic investors, with 30 manually specified signals. Two investors return for follow-up calls. The cases cover different phrasing, an absence of signals, relative dates, Indian amount formats, Hinglish, and changed commitments. The labels were written and checked against the schema before running any extractor on the new conversations. The extraction rules and prompts were held fixed. No reference labels were sent to model providers. Each model's score uses only that model's own predictions.

This is a small synthetic test authored for this project. It does not measure real-call performance, transcription quality or summary quality.

## Scoring

The same scorer evaluates each version. A detection match requires the correct signal type and evidence turn, paired one-to-one. A strict match also requires the exact subject, amount in whole rupees and date string, including date precision. F1 is twice the number of matched signals divided by the sum of predictions and reference signals. Different plausible evidence turns or date conventions can lose credit under this metric.

The supplied calls were used to shape the Python rules. The code has no case-ID, investor-name, or reference-label lookup during extraction. It does contain phrase rules tailored to some of the original conversations, including the Hinglish retirement and expense patterns and a rule that carries forward an amount when an investor says to keep it ready. The original 97.2% strict F1 was an in-sample result.

## Reproduce

The recorded strict and detection scores can be checked using the archived predictions and labels. Run the current pipeline from the project root to create a new evaluation.

```powershell
$env:PYTHONPATH = (Resolve-Path backend).Path
python -m holdout.evaluate
$env:GEMINI_MODEL = "gemini-3-flash-preview"
python -m holdout.evaluate gemini
Remove-Item Env:GEMINI_MODEL
```

Inspect the authored labels in `labels/` and the validated outputs in `predictions/`. Each score JSON includes per-call counts. A failed provider call leaves the run incomplete and produces no new final score for that version. Prior completed calls can be reused.

Python missed a hospital funding goal in H02 phrased as “earmark eighteen lakh” and the next-day commitment phrased as “You'll have the hospital estimate from me tomorrow.” It also assigned H08's “next week” a specific date. The label leaves that date null because the schema cannot represent a week without inventing a day.

## Results

| Version | Calls with output | Type and turn matches | Strict matches | Detection F1 | Strict F1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Python | 10/10 | 11/30 | 10/30 | 53.7% | 48.8% |
| Gemini 3 Flash Preview | 9/10 | 26/30 | 25/30 | 89.7% | 86.2% |
| Qwen 3.8 27B | 10/10 | 30/30 | 28/30 | 98.4% | 91.8% |

The Flash Preview score includes all ten calls. H05 contributed zero predictions because Gemini repeatedly changed ₹ to a nonbreaking hyphen in the evidence quote. The validator rejected the result, so the three reference signals in H05 count as misses. The prediction folder contains the nine accepted calls only.

The original Gemini 3.5 Flash run reached Google's free-tier request cap after five accepted outputs. On those five calls only, Python scored 38.1% strict F1, Gemini 3.5 Flash scored 84.8%, and Qwen scored 84.8%. See `gemini-3.5-flash-common-subset.json` for the exact subset and metrics. These values describe that subset of 16 signals.

