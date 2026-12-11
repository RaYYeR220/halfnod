"""Collect the task texts of every Multimodal-Mind2Web train task.

    python -I bench/py/train_vocab.py

Reads only the annotation_id and confirmed_task columns of the train shards (column
projection; shards already cached by extract.py are read from the cache) and writes
bench/data/train_task_texts.json, one text per task in shard order. The bench builds the
typing vocabulary for short goals from these texts.

A train task is left out when its annotation_id, or its text after lowercasing and
whitespace collapsing, also occurs in a test split (test_task, test_website, test_domain),
so no test task text can reach the vocabulary.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import extract  # noqa: E402

COLUMNS = ["annotation_id", "confirmed_task"]
TEST_SPLITS = ("test_task", "test_website", "test_domain")
OUT = extract.DATA_DIR / "train_task_texts.json"


def norm(s: str) -> str:
    return " ".join(str(s).lower().split())


def test_tasks(data_dir: Path) -> tuple[set[str], set[str], dict[str, int]]:
    """Task ids and normalised task texts of the extracted test splits."""
    ids: set[str] = set()
    texts: set[str] = set()
    counts: dict[str, int] = {}
    for split in TEST_SPLITS:
        path = data_dir / f"{split}.jsonl.gz"
        if not path.exists():
            raise SystemExit(f"missing {path}; run extract.py --split {split} first")
        seen: set[str] = set()
        for step in extract.read_jsonl_gz(path):
            if step["taskId"] in seen:
                continue
            seen.add(step["taskId"])
            ids.add(step["taskId"])
            texts.add(norm(step["task"]))
        counts[split] = len(seen)
    return ids, texts, counts


def train_texts(sha: str, cache_dir: Path) -> tuple[list[tuple[str, str]], int]:
    from huggingface_hub import HfFileSystem

    fs = HfFileSystem()
    shards = extract.list_shards(fs, "train", sha)
    if not shards:
        raise SystemExit("no train shards")
    tasks: dict[str, str] = {}
    rows = 0
    for i, shard in enumerate(shards):
        t0 = time.time()
        table = extract.load_shard(fs, shard, cache_dir, columns=COLUMNS)
        rows += table.num_rows
        for aid, text in zip(table.column("annotation_id").to_pylist(), table.column("confirmed_task").to_pylist()):
            if aid is not None and text and aid not in tasks:
                tasks[aid] = text
        print(f"  shard {i + 1}/{len(shards)} {shard.rsplit('/', 1)[-1]}: {table.num_rows} rows, {len(tasks)} tasks so far ({time.time() - t0:.1f}s)", flush=True)
    return list(tasks.items()), rows


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--revision", default=None, help="dataset revision; defaults to the one test_website was extracted from")
    ap.add_argument("--cache-dir", type=Path, default=extract.CACHE_DIR)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)

    revision = args.revision
    stats = extract.DATA_DIR / "test_website.stats.json"
    if revision is None and stats.exists():
        revision = json.loads(stats.read_text(encoding="utf-8")).get("revision")
    sha = extract.resolve_revision(revision or "main")
    print(f"{extract.DATASET}@{sha} train task texts -> {args.out}", flush=True)

    test_ids, test_texts, test_counts = test_tasks(extract.DATA_DIR)
    tasks, rows = train_texts(sha, args.cache_dir)
    same_id = [aid for aid, _ in tasks if aid in test_ids]
    same_text = [aid for aid, text in tasks if aid not in test_ids and norm(text) in test_texts]
    drop = set(same_id) | set(same_text)
    kept = [text for aid, text in tasks if aid not in drop]

    out = {
        "dataset": extract.DATASET,
        "revision": sha,
        "split": "train",
        "column": "confirmed_task",
        "rows": rows,
        "trainTasks": len(tasks),
        "testTasks": test_counts,
        "excluded": {"sameAnnotationId": len(same_id), "sameTextAsATestTask": len(same_text)},
        "tasks": len(kept),
        "texts": kept,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.out.with_name(args.out.name + ".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    tmp.replace(args.out)
    print(
        f"train rows {rows}, tasks {len(tasks)}; left out {len(same_id)} with a test annotation_id and "
        f"{len(same_text)} with a test task's text; wrote {len(kept)} texts",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
