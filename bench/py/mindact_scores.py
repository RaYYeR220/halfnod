"""Pull MindAct DeBERTa candidate scores for our extracted steps into a small gz JSON.

    python -I bench/py/mindact_scores.py
        --pkl   bench/data/raw/scores_all_data.pkl   (downloaded from osunlp/Mind2Web if missing)
        --steps bench/data/test_task.jsonl.gz bench/data/test_website.jsonl.gz
        --out   bench/data/mindact_scores.json.gz

Output: {"<taskId>_<actionUid>": {"<backend_node_id>": score, ...}, ...}, restricted to the
elements kept in each step (the scan set). Scores are the cross-encoder's sigmoid outputs
in (0, 1), not logits.
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import os
import pickle
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import extract  # noqa: E402

SCORES_REPO = "osunlp/Mind2Web"
SCORES_FILE = "scores_all_data.pkl"


class _NoGlobals(pickle.Unpickler):
    """The score file is plain dicts/strings/floats; refuse anything that needs a global."""

    def find_class(self, module, name):
        raise pickle.UnpicklingError(f"blocked global {module}.{name}")

    def persistent_load(self, pid):
        raise pickle.UnpicklingError("blocked persistent id")


def load_scores(path: Path) -> dict:
    with open(path, "rb") as f:
        data = _NoGlobals(f).load()
    if not isinstance(data, dict) or not isinstance(data.get("scores"), dict):
        raise ValueError("unexpected score file layout")
    return data["scores"]


def ensure_pkl(path: Path) -> Path:
    if path.exists():
        return path
    from huggingface_hub import hf_hub_download

    path.parent.mkdir(parents=True, exist_ok=True)
    got = hf_hub_download(SCORES_REPO, SCORES_FILE, repo_type="dataset", local_dir=str(path.parent))
    return Path(got)


def _sig(v: float) -> float:
    return float(f"{float(v):.5g}")


def collect(scores: dict, steps, restrict: bool = True) -> tuple[dict, dict]:
    out: dict = {}
    n = with_scores = target_scored = 0
    coverage = []
    for s in steps:
        n += 1
        key = f"{s['taskId']}_{s['actionUid']}"
        sc = scores.get(key)
        if sc is None:
            continue
        with_scores += 1
        ids = [e["id"] for e in s["els"]] if restrict else list(sc)
        out[key] = {bid: _sig(sc[bid]) for bid in ids if bid in sc}
        if s["els"]:
            coverage.append(len(out[key]) / len(s["els"]))
        if s["target"] and any(t in sc for t in s["target"]):
            target_scored += 1
    stats = {
        "steps": n,
        "steps_with_scores": with_scores,
        "steps_with_scored_target": target_scored,
        "median_els_scored_fraction": round(statistics.median(coverage), 3) if coverage else 0,
        "min_els_scored_fraction": round(min(coverage), 3) if coverage else 0,
    }
    return out, stats


def write_json_gz(obj, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=9) as gz:
        with io.TextIOWrapper(gz, encoding="utf-8") as f:
            json.dump(obj, f, separators=(",", ":"))
    os.replace(tmp, path)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--pkl", type=Path, default=extract.DATA_DIR / "raw" / SCORES_FILE)
    ap.add_argument(
        "--steps", type=Path, nargs="+",
        default=[extract.DATA_DIR / "test_task.jsonl.gz", extract.DATA_DIR / "test_website.jsonl.gz"],
    )
    ap.add_argument("--out", type=Path, default=extract.DATA_DIR / "mindact_scores.json.gz")
    ap.add_argument("--all-candidates", action="store_true", help="keep scores for every candidate, not only kept els")
    args = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)

    scores = load_scores(ensure_pkl(args.pkl))
    merged: dict = {}
    for path in args.steps:
        out, st = collect(scores, extract.read_jsonl_gz(path), restrict=not args.all_candidates)
        merged.update(out)
        print(f"{path.name}: {st}")
    write_json_gz(merged, args.out)
    print(f"wrote {args.out} ({args.out.stat().st_size / 1e6:.2f} MB, {len(merged)} steps)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
