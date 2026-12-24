"""Evaluate frozen synthetic holdout using the production extractors and scorer."""

import json
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from engine import extract, models, read_folder, save, score, verify

BASE = Path(__file__).resolve().parent
BASELINE_GEMINI = "gemini-3.5-flash"
RUN_DIR = BASE / "current"


def evaluate(version, calls):
    tag = version
    if version == "gemini" and models[version] != BASELINE_GEMINI:
        tag = models[version]
    dest = RUN_DIR / "predictions" / tag
    dest.mkdir(parents=True, exist_ok=True)
    histories = defaultdict(list)
    rows = []
    for call in calls:
        cid = call["call_id"]
        path = dest / (cid + ".json")
        history = histories[call["investor_id"]]
        if path.exists():
            row = json.loads(path.read_text(encoding="utf8"))
            if row["call"] != call or row["model"] != models[version]:
                raise ValueError(f"Stale prediction for {cid}")
            verify(call, row["result"])
        else:
            print(f"{version} {cid} started", flush=True)
            row = extract(call, history, version)
            save(path, row)
            time.sleep(7)
        history.append(row)
        rows.append(row)
    result = dict(model=models[version], **score(rows, BASE / "labels"))
    save(RUN_DIR / f"{tag}-score.json", result)
    return result


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("versions", nargs="*", default=list(models))
    args = parser.parse_args()
    calls = read_folder(BASE / "transcripts")
    if any(name not in models for name in args.versions):
        parser.error("Choose gemini or qwen")
    failed = False
    with ThreadPoolExecutor(3) as pool:
        futures = {name: pool.submit(evaluate, name, calls) for name in args.versions}
        for name, future in futures.items():
            try:
                print(name, future.result(), flush=True)
            except Exception as exc:
                failed = True
                print(
                    name,
                    type(exc).__name__,
                    str(exc) if isinstance(exc, (ValueError, RuntimeError)) else "",
                    flush=True,
                )
    if failed:
        raise SystemExit(1)
