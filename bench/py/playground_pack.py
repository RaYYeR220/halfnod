"""Build the web playground pack: a few short Mind2Web tasks with cropped screenshots.

    python -I bench/py/playground_pack.py --split test_website --tasks 20

Reads steps from bench/data/<split>.jsonl.gz (run extract.py first), picks tasks with
4-8 steps, at least one TYPE, a target on every step and no personal details in the task
text, then fetches only those rows' screenshots from the Hugging Face dataset viewer.
Writes apps/web/public/playground/<taskId>/{step-<n>.webp, task.json} and index.json.
"""
from __future__ import annotations

import argparse
import collections
import io
import json
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import extract  # noqa: E402

SOURCE = "Multimodal-Mind2Web (OSU NLP), OpenRAIL; Deng et al. NeurIPS 2023"
ROWS_API = "https://datasets-server.huggingface.co/rows"
ASSET_PREFIX = "https://datasets-server.huggingface.co/"
REPO_ROOT = extract.BENCH_DIR.parent
OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "playground"
MIN_STEPS, MAX_STEPS = 4, 8
CONTEXT_BELOW_TARGET = 400
WEBP_MAX = 16383
MAX_IMAGE_BYTES = 40 << 20
UA = "halfnod-bench/0.1"

# Unambiguous given names; ordinary words that double as names (May, Will, Bill...) are left out.
_FIRST_NAMES = (
    "james john robert michael william david richard joseph thomas charles christopher daniel matthew "
    "anthony donald steven paul andrew joshua kenneth kevin brian george timothy ronald jason edward "
    "jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel "
    "gregory alexander patrick jack dennis jerry tyler aaron jose henry adam douglas nathan peter zachary "
    "kyle noah ethan jeremy walter christian keith roger terry austin sean gerald carl harold dylan arthur "
    "lawrence jordan jesse bryan billy bruce gabriel joe logan albert willie alan eugene russell vincent "
    "mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty sandra "
    "margaret ashley kimberly emily donna michelle carol amanda melissa deborah stephanie rebecca sharon "
    "laura cynthia kathleen amy angela shirley brenda emma anna pamela nicole samantha katherine christine "
    "helen debra rachel carolyn janet maria catherine heather diane olivia julie joyce victoria kelly "
    "christina lauren joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa sara "
    "madison kathryn janice jean abigail alice judy sophia grace denise amber doris marilyn danielle "
    "beverly isabella theresa diana natalie brittany charlotte marie kayla alexis lori "
    "chris devin harry taylor lebron kobe"
).split()
# Performers in Mind2Web task texts whose names have no common given name.
_NAMED_PEOPLE = ("bad bunny", "timtaj")
_NAME_RE = re.compile(
    r"\b(?:" + "|".join(_FIRST_NAMES + [re.escape(p) for p in _NAMED_PEOPLE]) + r")\b", re.IGNORECASE
)
_PII_RE = re.compile(
    r"[\w.+-]+@[\w-]+\.[\w.]+"  # email
    r"|\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b"  # phone
    r"|\b(?:my name|named|name is|first name|last name|full name)\b"
    r"|\b(?:artist|singer|player|actor|author|creator)\s+(?!and\b|or\b|of\b|for\b|in\b|on\b|with\b)[\w.]+",
    re.IGNORECASE,
)
_GREETING_RE = re.compile(r"\b(?:hi|hello|welcome|signed in as)\s*,?\s+[A-Z][a-z]+", re.IGNORECASE)
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def has_personal_details(text: str) -> bool:
    return bool(_NAME_RE.search(text) or _PII_RE.search(text))


def scrub(obj):
    """Mask e-mail addresses anywhere in a Step (the crawl's shared account shows up in aria labels)."""
    if isinstance(obj, str):
        return _EMAIL_RE.sub("[email]", obj)
    if isinstance(obj, list):
        return [scrub(v) for v in obj]
    if isinstance(obj, dict):
        return {k: scrub(v) for k, v in obj.items()}
    return obj


def page_shows_person(step: dict) -> bool:
    """A logged-in greeting or a profile link usually shows someone's name or handle."""
    for e in step["els"]:
        t = e.get("text", "") + " " + e.get("label", "")
        if _GREETING_RE.search(t) or "view profile" in t.lower():
            return True
    return False


def crop_height(step: dict, img_h: int) -> int:
    tg = [e for e in step["els"] if e["id"] in set(step["target"])]
    target_y = max((e["bbox"][1] for e in tg), default=0)
    want = max(1080, int(target_y) + CONTEXT_BELOW_TARGET)
    return max(1, min(img_h, want, WEBP_MAX))


def eligible(steps: list[dict]) -> bool:
    n = steps[0]["nSteps"]
    if not (MIN_STEPS <= n <= MAX_STEPS):
        return False
    if sorted(s["step"] for s in steps) != list(range(n)):
        return False
    if not any(s["op"] == "TYPE" for s in steps):
        return False
    if not all(s["target"] for s in steps):
        return False
    if has_personal_details(steps[0]["task"]):
        return False
    return not any(page_shows_person(s) for s in steps)


def pick_tasks(tasks: "collections.OrderedDict[str, list]", k: int) -> list[str]:
    """Round-robin over websites (in order of first appearance) for variety."""
    by_site: collections.OrderedDict[str, list[str]] = collections.OrderedDict()
    for tid, steps in tasks.items():
        if eligible(steps):
            by_site.setdefault(steps[0]["website"], []).append(tid)
    chosen: list[str] = []
    while len(chosen) < k and any(by_site.values()):
        for site in by_site:
            if by_site[site] and len(chosen) < k:
                chosen.append(by_site[site].pop(0))
    return chosen


# ---------------------------------------------------------------- network


def _get(url: str, timeout: int = 60, retries: int = 3) -> bytes:
    err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read(MAX_IMAGE_BYTES + 1)
            break
        except Exception as e:
            err = e
            time.sleep(2 * (attempt + 1))
    else:
        raise RuntimeError(f"GET failed: {url[:120]}") from err
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError(f"response too large: {url[:120]}")
    return data


def row_offsets(split: str, sha: str) -> dict[str, int]:
    """action_uid -> global row index in the split (shards concatenated in name order)."""
    from huggingface_hub import HfFileSystem

    fs = HfFileSystem()
    out: dict[str, int] = {}
    base = 0
    for shard in extract.list_shards(fs, split, sha):
        t = extract.load_shard(fs, shard, extract.CACHE_DIR, columns=["action_uid"])
        for i, uid in enumerate(t.column("action_uid").to_pylist()):
            out[uid] = base + i
        base += t.num_rows
    return out


def fetch_rows(split: str, offset: int, length: int) -> list[dict]:
    q = urllib.parse.urlencode(
        {"dataset": extract.DATASET, "config": "default", "split": split, "offset": offset, "length": length}
    )
    data = json.loads(_get(f"{ROWS_API}?{q}"))
    return [r["row"] for r in data.get("rows", [])]


def save_webp(img_bytes: bytes, step: dict, path: Path) -> dict:
    from PIL import Image

    with Image.open(io.BytesIO(img_bytes)) as im:
        im = im.convert("RGB")
        full_w, full_h = im.size
        h = crop_height(step, full_h)
        w = min(full_w, 1280)
        im.crop((0, 0, w, h)).save(path, "WEBP", quality=70, method=6)
    return {"step": step["step"], "file": path.name, "width": w, "height": h, "pageHeight": full_h}


# ---------------------------------------------------------------- main


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--split", default="test_website", choices=extract.SPLITS)
    ap.add_argument("--tasks", type=int, default=20)
    ap.add_argument("--steps-file", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    ap.add_argument("--dry-run", action="store_true", help="only list the tasks that would be packed")
    args = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    if args.tasks > 20:
        raise SystemExit("the playground pack is capped at 20 tasks")

    steps_file = args.steps_file or extract.DATA_DIR / f"{args.split}.jsonl.gz"
    tasks: collections.OrderedDict[str, list] = collections.OrderedDict()
    for s in extract.read_jsonl_gz(steps_file):
        tasks.setdefault(s["taskId"], []).append(s)
    for v in tasks.values():
        v.sort(key=lambda s: s["step"])
    chosen = pick_tasks(tasks, args.tasks)
    print(f"{len(chosen)} tasks chosen from {len(tasks)}")
    for tid in chosen:
        st = tasks[tid]
        print(f"  {st[0]['website']:16s} {len(st)} steps  {st[0]['task'][:110]}")
    if args.dry_run:
        return 0

    sha = extract.resolve_revision("main")
    offsets = row_offsets(args.split, sha)
    args.out.mkdir(parents=True, exist_ok=True)
    index = []
    total = 0
    for tid in chosen:
        steps = tasks[tid]
        rows_at = [offsets[s["actionUid"]] for s in steps]
        if rows_at != list(range(rows_at[0], rows_at[0] + len(rows_at))):
            print(f"  skip {tid}: rows not contiguous")
            continue
        rows = fetch_rows(args.split, rows_at[0], len(rows_at))
        if [r.get("action_uid") for r in rows] != [s["actionUid"] for s in steps]:
            print(f"  skip {tid}: dataset viewer rows do not match")
            continue
        tmp = args.out / f".{tid}.tmp"
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        shots = []
        for s, r in zip(steps, rows):
            src = (r.get("screenshot") or {}).get("src", "")
            if not src.startswith(ASSET_PREFIX):
                raise RuntimeError(f"unexpected screenshot url for {s['actionUid']}")
            shots.append(save_webp(_get(src), s, tmp / f"step-{s['step']}.webp"))
        doc = {
            "taskId": tid,
            "task": steps[0]["task"],
            "website": steps[0]["website"],
            "domain": steps[0]["domain"],
            "nSteps": steps[0]["nSteps"],
            "source": SOURCE,
            "revision": sha,
            "steps": scrub(steps),
            "shots": shots,
        }
        (tmp / "task.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        dest = args.out / tid
        shutil.rmtree(dest, ignore_errors=True)
        tmp.rename(dest)
        size = sum(p.stat().st_size for p in dest.iterdir())
        total += size
        index.append(
            {
                "taskId": tid,
                "task": doc["task"],
                "website": doc["website"],
                "domain": doc["domain"],
                "nSteps": doc["nSteps"],
                "ops": [s["op"] for s in steps],
            }
        )
        print(f"  packed {tid} ({size / 1e3:.0f} kB)")
    (args.out / "index.json").write_text(
        json.dumps({"source": SOURCE, "split": args.split, "revision": sha, "tasks": index}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    print(f"wrote {len(index)} tasks to {args.out} ({total / 1e6:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
