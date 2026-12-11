"""Convert Multimodal-Mind2Web parquet shards into compact Step JSONL files.

One gzipped JSON line per action step: task text, operation, gold target ids and the
scannable elements of the page (interactive candidates plus every positive) in DOM order.

    python -I bench/py/extract.py --split test_website
    python -I bench/py/extract.py --split train --max-tasks 300      # -> train_sub.jsonl.gz

Only the text columns are read (column projection); screenshots are never downloaded here.
Projected shards are cached under bench/data/cache/, so reruns skip the download.
"""
from __future__ import annotations

import argparse
import collections
import gzip
import io
import json
import math
import os
import re
import statistics
import sys
import time
from pathlib import Path
from typing import Iterable, Iterator

DATASET = "osunlp/Multimodal-Mind2Web"
SPLITS = ("test_task", "test_website", "test_domain", "train")
COLUMNS = [
    "annotation_id",
    "action_uid",
    "confirmed_task",
    "website",
    "domain",
    "operation",
    "pos_candidates",
    "neg_candidates",
    "cleaned_html",
    "action_reprs",
    "target_action_index",
]
OPS = frozenset({"CLICK", "TYPE", "SELECT"})
INTERACTIVE_TAGS = frozenset({"a", "button", "input", "select", "textarea", "option", "label", "summary"})
INTERACTIVE_ROLES = frozenset(
    {
        "button", "link", "checkbox", "radio", "tab", "menuitem", "option", "combobox",
        "textbox", "switch", "searchbox", "listbox", "treeitem",
    }
)
TEXT_MAX = 120
ATTR_MAX = 120
HREF_MAX = 300
VIEWPORT_H = 1080

BENCH_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BENCH_DIR / "data"
CACHE_DIR = DATA_DIR / "cache"

_BID_RE = re.compile(r'backend_node_id="([^"]*)"')


# ---------------------------------------------------------------- small helpers


def _progress(msg: str) -> None:
    print(msg, flush=True)


def _num(v: float) -> float | int:
    return int(v) if float(v).is_integer() else round(v, 3)


def parse_bbox(s) -> list | None:
    """'x,y,w,h' -> [x, y, w, h]; None when missing or malformed."""
    if not isinstance(s, str) or not s.strip():
        return None
    parts = s.split(",")
    if len(parts) != 4:
        return None
    try:
        vals = [float(p) for p in parts]
    except ValueError:
        return None
    if not all(math.isfinite(v) for v in vals):
        return None
    return [_num(v) for v in vals]


def _clean(s, limit: int) -> str:
    if s is None:
        return ""
    return " ".join(str(s).split())[:limit].rstrip()


def _truthy(v) -> bool:
    return str(v).strip().lower() in ("true", "1", "yes") if v is not None else False


def _role_tokens(role: str | None) -> list[str]:
    return str(role).lower().split() if role else []


def in_filter(el: dict) -> bool:
    """Interactive filter, reconstructible from El fields alone."""
    if el.get("tag", "").lower() in INTERACTIVE_TAGS:
        return True
    if any(t in INTERACTIVE_ROLES for t in _role_tokens(el.get("role"))):
        return True
    return bool(el.get("clickable"))


def has_size(bbox) -> bool:
    return bbox is not None and bbox[2] > 0 and bbox[3] > 0


def _load_json(v):
    return json.loads(v) if isinstance(v, (str, bytes)) else (v or {})


# ---------------------------------------------------------------- DOM parsing


def dom_index(html: str) -> dict[str, int]:
    """backend_node_id -> position of its first occurrence in cleaned_html."""
    idx: dict[str, int] = {}
    for m in _BID_RE.finditer(html or ""):
        idx.setdefault(m.group(1), len(idx))
    return idx


def _parse_tree(html: str, mode: str):
    from lxml import etree

    data = html.encode("utf-8")
    if mode == "xml":
        parser = etree.XMLParser(
            recover=True, resolve_entities=False, no_network=True, load_dtd=False,
            huge_tree=True, remove_comments=True, remove_pis=True,
        )
        return etree.fromstring(data, parser)
    parser = etree.HTMLParser(no_network=True, remove_comments=True, remove_pis=True, huge_tree=True)
    return etree.fromstring(data, parser)


def parse_dom(html: str, expected: int) -> tuple[dict, str]:
    """backend_node_id -> lxml element. Tries strict-ish XML first (cleaned_html is
    serialized XML-like markup), falls back to the HTML parser if many ids are lost."""
    best: dict = {}
    used = "none"
    if not html:
        return best, used
    for mode in ("xml", "html"):
        try:
            root = _parse_tree(html, mode)
        except Exception:
            root = None
        if root is None:
            continue
        nodes: dict = {}
        for el in root.iter():
            if not isinstance(el.tag, str):
                continue
            bid = el.get("backend_node_id")
            if bid is not None and bid not in nodes:
                nodes[bid] = el
        if len(nodes) > len(best):
            best, used = nodes, mode
        if len(nodes) >= 0.99 * expected:
            break
    return best, used


def node_text(el) -> str:
    if el is None:
        return ""
    return _clean(" ".join(el.itertext()), TEXT_MAX)


# ---------------------------------------------------------------- row -> Step


def _merge_attrs(attrs: dict, node) -> dict:
    """cleaned_html attributes, overridden by the candidate's own (non-empty) attributes."""
    merged = dict(node.attrib) if node is not None else {}
    merged.update({k: v for k, v in attrs.items() if v not in (None, "")})
    return merged


def _tag(cand: dict, node) -> str:
    return str(cand.get("tag") or (node.tag if node is not None else "") or "").lower()


def _make_el(bid: str, tag: str, merged: dict, node, bbox) -> dict:
    el = {"id": bid, "tag": tag, "text": node_text(node)}
    label = ""
    for key in ("aria_label", "aria-label", "alt", "title"):
        label = _clean(merged.get(key), ATTR_MAX)
        if label:
            break
    optional = (
        ("role", _clean(merged.get("role"), ATTR_MAX)),
        ("label", label),
        ("placeholder", _clean(merged.get("placeholder"), ATTR_MAX)),
        ("inputType", _clean(merged.get("type"), ATTR_MAX).lower()),
        ("name", _clean(merged.get("name"), ATTR_MAX)),
        ("href", _clean(merged.get("href"), HREF_MAX)),
    )
    for key, val in optional:
        if val:
            el[key] = val
    el["bbox"] = bbox if bbox is not None else [0, 0, 0, 0]
    el["clickable"] = _truthy(merged.get("is_clickable"))
    return el


def row_to_step(row: dict) -> tuple[dict, dict]:
    """One parquet row -> (Step dict, per-row diagnostics)."""
    op = _load_json(row["operation"])
    op_name = str(op.get("op", "")).upper()
    if op_name not in OPS:
        raise ValueError(f"unknown op {op_name!r} in action {row.get('action_uid')}")
    html = row.get("cleaned_html") or ""
    order = dom_index(html)

    pos_raw = [_load_json(c) for c in (row.get("pos_candidates") or [])]
    neg_raw = [_load_json(c) for c in (row.get("neg_candidates") or [])]
    seen: dict[str, tuple[dict, dict, bool, int]] = {}
    dups = 0
    for seq, (cand, is_pos) in enumerate([(c, True) for c in pos_raw] + [(c, False) for c in neg_raw]):
        attrs = _load_json(cand.get("attributes"))
        bid = str(cand.get("backend_node_id") or attrs.get("backend_node_id") or "")
        if not bid:
            continue
        if bid in seen:
            dups += 1
            continue
        seen[bid] = (cand, attrs, is_pos, seq)

    pos_ids = {bid for bid, (_, _, p, _) in seen.items() if p}
    top_ids = {
        bid for bid, (c, _, p, _) in seen.items() if p and _truthy(c.get("is_top_level_target"))
    }
    target_set = top_ids or pos_ids

    nodes, parser_used = parse_dom(html, len(order))
    missing = 0

    def sort_key(bid: str):
        i = order.get(bid)
        return (0, i, 0) if i is not None else (1, 0, seen[bid][3])

    kept = []
    for bid in sorted(seen, key=sort_key):
        cand, attrs, is_pos, _ = seen[bid]
        bbox = parse_bbox(attrs.get("bounding_box_rect"))
        node = nodes.get(bid)
        merged = _merge_attrs(attrs, node)
        tag = _tag(cand, node)
        if not is_pos:
            if not has_size(bbox):
                continue
            probe = {"tag": tag, "role": merged.get("role"), "clickable": _truthy(merged.get("is_clickable"))}
            if not in_filter(probe):
                continue
        el = _make_el(bid, tag, merged, node, bbox)
        if bid not in order:
            missing += 1
        kept.append(el)

    step_idx = int(row["target_action_index"])
    reprs = list(row.get("action_reprs") or [])
    step = {
        "taskId": row["annotation_id"],
        "actionUid": row["action_uid"],
        "step": step_idx,
        "nSteps": len(reprs),
        "website": row.get("website") or "",
        "domain": row.get("domain") or "",
        "task": row.get("confirmed_task") or "",
        "op": op_name,
        "value": op.get("value") or "",
        "target": [e["id"] for e in kept if e["id"] in target_set],
        "prev": reprs[:step_idx],
        "els": kept,
    }
    info = {
        "candidates": len(seen),
        "duplicates": dups,
        "missing_in_html": missing,
        "parser": parser_used,
        "original_op": str(op.get("original_op") or op_name).upper(),
        "positives": len(pos_ids),
    }
    return step, info


# ---------------------------------------------------------------- split level


def _pct(n: int, d: int) -> float:
    return round(100.0 * n / d, 2) if d else 0.0


def summarize(steps: list[dict], infos: list[dict]) -> dict:
    tasks = collections.OrderedDict()
    for s in steps:
        tasks.setdefault(s["taskId"], []).append(s)
    n = len(steps)
    els = [len(s["els"]) for s in steps]
    with_target = [s for s in steps if s["target"]]
    outside = below = zero = 0
    for s in with_target:
        tg = [e for e in s["els"] if e["id"] in set(s["target"])]
        if not any(in_filter(e) for e in tg):
            outside += 1
        if all(not has_size(e["bbox"]) for e in tg):
            zero += 1
        if min(e["bbox"][1] for e in tg) >= VIEWPORT_H:
            below += 1
    complete = sum(
        1 for v in tasks.values() if sorted(s["step"] for s in v) == list(range(v[0]["nSteps"]))
    )
    srt = sorted(els) or [0]
    return {
        "tasks": len(tasks),
        "steps": n,
        "websites": len({s["website"] for s in steps}),
        "ops": dict(collections.Counter(s["op"] for s in steps)),
        "original_ops": dict(collections.Counter(i["original_op"] for i in infos)),
        "els_per_step": {
            "median": statistics.median(srt),
            "mean": round(statistics.mean(srt), 1),
            "p90": srt[min(len(srt) - 1, int(0.9 * len(srt)))],
            "min": srt[0],
            "max": srt[-1],
        },
        "empty_target_steps": n - len(with_target),
        "empty_target_pct": _pct(n - len(with_target), n),
        "target_outside_filter_steps": outside,
        "target_outside_filter_pct": _pct(outside, len(with_target)),
        "target_zero_size_steps": zero,
        "target_below_first_viewport_pct": _pct(below, len(with_target)),
        "multi_target_steps": sum(1 for s in with_target if len(s["target"]) > 1),
        "complete_tasks": complete,
        "candidates_total": sum(i["candidates"] for i in infos),
        "kept_total": sum(els),
        "missing_in_html": sum(i["missing_in_html"] for i in infos),
        "duplicate_candidates": sum(i["duplicates"] for i in infos),
        "html_parser": dict(collections.Counter(i["parser"] for i in infos)),
    }


def build_steps(rows: Iterable[dict], max_tasks: int | None = None) -> tuple[list[dict], dict]:
    """Rows (grouped by task, as stored in the parquet) -> steps sorted by (task order, step).
    With max_tasks, stops at the first row of task max_tasks + 1."""
    tasks: collections.OrderedDict[str, list] = collections.OrderedDict()
    infos: list[dict] = []
    last = None
    breaks = 0
    for row in rows:
        tid = row["annotation_id"]
        if tid not in tasks:
            if max_tasks is not None and len(tasks) >= max_tasks:
                break
            tasks[tid] = []
        elif tid != last:
            breaks += 1
        last = tid
        step, info = row_to_step(row)
        tasks[tid].append(step)
        infos.append(info)
    steps = [s for v in tasks.values() for s in sorted(v, key=lambda s: s["step"])]
    stats = summarize(steps, infos)
    stats["non_contiguous_rows"] = breaks
    return steps, stats


def write_jsonl_gz(steps: Iterable[dict], path) -> None:
    """Deterministic gzip (mtime 0), written atomically."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=9) as gz:
        with io.TextIOWrapper(gz, encoding="utf-8", newline="\n") as f:
            for s in steps:
                f.write(json.dumps(s, ensure_ascii=False, separators=(",", ":")))
                f.write("\n")
    os.replace(tmp, path)


def read_jsonl_gz(path) -> Iterator[dict]:
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


# ---------------------------------------------------------------- data source


def resolve_revision(revision: str) -> str:
    from huggingface_hub import HfApi

    return HfApi().dataset_info(DATASET, revision=revision).sha


def list_shards(fs, split: str, sha: str) -> list[str]:
    base = f"datasets/{DATASET}@{sha}/data"
    paths = fs.ls(base, detail=False)
    return sorted(p for p in paths if p.rsplit("/", 1)[-1].startswith(split + "-"))


def _cache_path(cache_dir: Path, shard: str) -> Path:
    name = shard.rsplit("/", 1)[-1]
    if name.endswith(".parquet"):
        name = name[: -len(".parquet")]
    return cache_dir / f"{name}.cols.parquet"


def load_shard(fs, shard: str, cache_dir: Path | None, columns=COLUMNS, retries: int = 3):
    """Projected read of one shard. The cache only ever holds the full COLUMNS set;
    narrower reads use it when present and never write it."""
    import pyarrow.parquet as pq

    cached = _cache_path(cache_dir, shard) if cache_dir else None
    if cached is not None and cached.exists():
        return pq.read_table(cached, columns=list(columns))
    if set(columns) != set(COLUMNS):
        cached = None
    err = None
    for attempt in range(retries):
        try:
            with fs.open(shard, "rb", block_size=1 << 20) as f:
                table = pq.ParquetFile(f).read(columns=columns)
            break
        except Exception as e:  # network hiccups
            err = e
            time.sleep(2 * (attempt + 1))
    else:
        raise RuntimeError(f"failed to read {shard}") from err
    if cached is not None:
        cached.parent.mkdir(parents=True, exist_ok=True)
        tmp = cached.with_name(cached.name + ".tmp")
        pq.write_table(table, tmp, compression="zstd")
        os.replace(tmp, cached)
    return table


def iter_rows(split: str, sha: str, cache_dir: Path | None, log=None) -> Iterator[dict]:
    from huggingface_hub import HfFileSystem

    fs = HfFileSystem()
    shards = list_shards(fs, split, sha)
    if not shards:
        raise SystemExit(f"no shards for split {split!r}")
    for i, shard in enumerate(shards):
        t0 = time.time()
        table = load_shard(fs, shard, cache_dir)
        (log or _progress)(f"  shard {i + 1}/{len(shards)} {shard.rsplit('/', 1)[-1]}: {table.num_rows} rows ({time.time() - t0:.1f}s)")
        for batch in table.to_batches(max_chunksize=32):
            yield from batch.to_pylist()


# ---------------------------------------------------------------- CLI


def print_stats(name: str, st: dict) -> None:
    e = st["els_per_step"]
    print(f"== {name}")
    print(f"  tasks {st['tasks']}  steps {st['steps']}  websites {st['websites']}  complete tasks {st['complete_tasks']}")
    print(f"  ops {st['ops']}  original ops {st['original_ops']}")
    print(f"  els/step median {e['median']} mean {e['mean']} p90 {e['p90']} max {e['max']}")
    print(f"  empty target {st['empty_target_steps']} ({st['empty_target_pct']}%)")
    print(
        f"  target outside interactive filter (kept) {st['target_outside_filter_steps']} "
        f"({st['target_outside_filter_pct']}% of steps with a target)"
    )
    print(
        f"  zero-size targets {st['target_zero_size_steps']}  below first viewport {st['target_below_first_viewport_pct']}%  "
        f"multi-target {st['multi_target_steps']}"
    )
    print(
        f"  candidates {st['candidates_total']} -> kept {st['kept_total']}  missing in html {st['missing_in_html']}  "
        f"parser {st['html_parser']}  non-contiguous rows {st.get('non_contiguous_rows', 0)}"
    )


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--split", required=True, choices=SPLITS)
    ap.add_argument("--max-tasks", type=int, default=None, help="keep only the first N tasks (train -> train_sub)")
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--cache-dir", type=Path, default=CACHE_DIR)
    ap.add_argument("--no-cache", action="store_true")
    ap.add_argument("--revision", default="main", help="dataset revision (resolved to a commit sha)")
    args = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)

    name = "train_sub" if args.split == "train" and args.max_tasks else args.split
    out = args.out or DATA_DIR / f"{name}.jsonl.gz"
    sha = resolve_revision(args.revision)
    _progress(f"{DATASET}@{sha} split={args.split} -> {out}")
    t0 = time.time()
    rows = iter_rows(args.split, sha, None if args.no_cache else args.cache_dir)
    steps, stats = build_steps(rows, args.max_tasks)
    write_jsonl_gz(steps, out)
    stats.update(
        {
            "split": args.split,
            "name": name,
            "dataset": DATASET,
            "revision": sha,
            "max_tasks": args.max_tasks,
            "bytes": out.stat().st_size,
            "seconds": round(time.time() - t0, 1),
        }
    )
    stats_path = out.with_name(out.name.replace(".jsonl.gz", "") + ".stats.json")
    stats_path.write_text(json.dumps(stats, indent=2), encoding="utf-8")
    print_stats(name, stats)
    print(f"  wrote {out} ({stats['bytes'] / 1e6:.2f} MB) and {stats_path.name} in {stats['seconds']}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
