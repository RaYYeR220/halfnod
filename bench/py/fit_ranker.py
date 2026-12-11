"""Fit the feature ranker: a conditional logit (softmax over a step's elements) with L2.

Features come from the TypeScript featurizer, the single source of truth:

    pnpm -F bench featurize --split train_sub
    pnpm -F bench featurize --split test_task
    python bench/py/fit_ranker.py --train train_sub --eval test_task

Writes packages/engine/src/rank/weights.{goal,nogoal}.json and bench/results/ranker.json.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
FEATS = ROOT / "bench" / ".cache" / "feats"
RANK_DIR = ROOT / "packages" / "engine" / "src" / "rank"
RESULTS = ROOT / "bench" / "results"
LAMBDAS = (1e-4, 1e-3, 1e-2, 1e-1)
KS = (1, 3, 5, 10, 30, 60)


class Split:
    """Rows of the steps that have at least one gold target, grouped by step."""

    def __init__(self, X: np.ndarray, n: np.ndarray, targets: list[list[int]], tasks: list[str], names: list[str]):
        self.X, self.n, self.targets, self.tasks, self.names = X, n, targets, tasks, names
        self.starts = np.concatenate([[0], np.cumsum(n)[:-1]]).astype(np.int64)
        self.step_of = np.repeat(np.arange(len(n)), n)
        mask = np.zeros(len(X), dtype=bool)
        for s, t in enumerate(targets):
            mask[self.starts[s] + np.asarray(t, dtype=np.int64)] = True
        self.mask = mask

    def subset(self, keep: np.ndarray) -> "Split":
        rows = np.concatenate([np.arange(self.starts[s], self.starts[s] + self.n[s]) for s in keep])
        return Split(
            self.X[rows],
            self.n[keep],
            [self.targets[s] for s in keep],
            [self.tasks[s] for s in keep],
            self.names,
        )


def load(split: str, mode: str, feats_dir: Path) -> tuple[Split, dict]:
    meta_path = feats_dir / f"{split}.{mode}.json"
    bin_path = feats_dir / f"{split}.{mode}.f32"
    if not meta_path.exists() or not bin_path.exists():
        sys.exit(f"missing {meta_path.name}; run: pnpm -F bench featurize --split {split}")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    names = list(meta["names"])
    X = np.fromfile(bin_path, dtype="<f4").astype(np.float64).reshape(-1, len(names))
    steps = meta["steps"]
    n = np.array([s["n"] for s in steps], dtype=np.int64)
    if n.sum() != len(X):
        sys.exit(f"{bin_path.name}: {len(X)} rows, meta says {n.sum()}")
    full = Split(X, n, [s["target"] for s in steps], [s["taskId"] for s in steps], names)
    keep = np.array([i for i, s in enumerate(steps) if s["target"] and s["n"] > 0], dtype=np.int64)
    no_target = sum(1 for s in steps if s.get("rawTargets", len(s["target"])) == 0)
    counts = {
        "steps_total": len(steps),
        "steps_scored": int(len(keep)),
        "excluded_no_target": no_target,
        "excluded_target_outside_filter": len(steps) - int(len(keep)) - no_target,
    }
    return full.subset(keep), counts


def _seg_sum(a: np.ndarray, starts: np.ndarray) -> np.ndarray:
    return np.add.reduceat(a, starts, axis=0)


def objective(w: np.ndarray, d: Split, l2: float, hessian: bool = False):
    z = d.X @ w
    zmax = np.maximum.reduceat(z, d.starts)
    e = np.exp(z - zmax[d.step_of])
    Z = _seg_sum(e, d.starts)
    zt = np.where(d.mask, z, -np.inf)
    ztmax = np.maximum.reduceat(zt, d.starts)
    et = np.exp(zt - ztmax[d.step_of])
    Zt = _seg_sum(et, d.starts)
    S = len(d.n)
    lse, lse_t = zmax + np.log(Z), ztmax + np.log(Zt)
    loss = float(np.mean(lse - lse_t)) + 0.5 * l2 * float(w @ w)
    p = e / Z[d.step_of]
    q = et / Zt[d.step_of]
    grad = d.X.T @ (p - q) / S + l2 * w
    if not hessian:
        return loss, grad, None
    Ep = _seg_sum(d.X * p[:, None], d.starts)
    Eq = _seg_sum(d.X * q[:, None], d.starts)
    H = (d.X.T @ (d.X * (p - q)[:, None]) - Ep.T @ Ep + Eq.T @ Eq) / S + l2 * np.eye(len(w))
    return loss, grad, H


def fit(d: Split, l2: float, iters: int = 50) -> np.ndarray:
    """Damped Newton with backtracking; falls back to a gradient step if the Hessian misleads."""
    w = np.zeros(d.X.shape[1])
    loss, g, H = objective(w, d, l2, hessian=True)
    for _ in range(iters):
        try:
            step = -np.linalg.solve(H, g)
            if g @ step >= 0:
                step = -g
        except np.linalg.LinAlgError:
            step = -g
        t = 1.0
        while True:
            w_new = w + t * step
            loss_new, _, _ = objective(w_new, d, l2)
            if loss_new <= loss + 1e-4 * t * (g @ step) or t < 1e-8:
                break
            t *= 0.5
        converged = abs(loss - loss_new) < 1e-9
        w = w_new
        loss, g, H = objective(w, d, l2, hessian=True)
        if converged or np.linalg.norm(g) < 1e-7:
            break
    return w


def scores(w_raw: np.ndarray, d: Split) -> np.ndarray:
    return d.X @ w_raw


def metrics(w_raw: np.ndarray, d: Split, counts: dict | None = None) -> dict:
    s = scores(w_raw, d)
    ranks = []
    loglik = []
    for i, (a, k) in enumerate(zip(d.starts, d.n)):
        seg = s[a : a + k]
        t = np.asarray(d.targets[i], dtype=np.int64)
        best = seg[t].max()
        others = np.ones(k, dtype=bool)
        others[t] = False
        ranks.append(1 + int(np.sum(seg[others] >= best)))
        m = seg.max()
        lse = m + np.log(np.exp(seg - m).sum())
        loglik.append(lse - (m + np.log(np.exp(seg[t] - m).sum())))
    r = np.array(ranks)
    out = {f"R@{k}": round(float(np.mean(r <= k)), 4) for k in KS}
    out["MRR"] = round(float(np.mean(1.0 / r)), 4)
    out["nll"] = round(float(np.mean(loglik)), 4)
    out["median_rank"] = float(np.median(r))
    out["steps_scored"] = int(len(r))
    if counts:
        out.update({k: v for k, v in counts.items() if k != "steps_scored"})
    return out


def standardise(d: Split) -> tuple[Split, np.ndarray]:
    sd = d.X.std(axis=0)
    sd[sd < 1e-9] = 1.0
    scaled = Split(d.X / sd, d.n, d.targets, d.tasks, d.names)
    return scaled, sd


def choose_lambda(d: Split) -> tuple[float, dict]:
    tasks = list(dict.fromkeys(d.tasks))
    held = set(tasks[int(len(tasks) * 0.8) :])
    fit_idx = np.array([i for i, t in enumerate(d.tasks) if t not in held])
    val_idx = np.array([i for i, t in enumerate(d.tasks) if t in held])
    tr, va = d.subset(fit_idx), d.subset(val_idx)
    trs, sd = standardise(tr)
    table = {}
    for l2 in LAMBDAS:
        w = fit(trs, l2) / sd
        table[str(l2)] = metrics(w, va)
    best = min(LAMBDAS, key=lambda l2: table[str(l2)]["nll"])
    return best, table


def load_weights(path: Path, names: list[str]) -> np.ndarray:
    obj = json.loads(path.read_text(encoding="utf-8"))
    by_name = dict(zip(obj["names"], obj["w"]))
    return np.array([float(by_name.get(n, 0.0)) for n in names])


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--train", default="train_sub")
    ap.add_argument("--eval", default="test_task")
    ap.add_argument("--feats", type=Path, default=FEATS)
    ap.add_argument("--l2", type=float, default=None, help="skip the held-out search and use this L2")
    ap.add_argument("--dry-run", action="store_true", help="report only, do not write weights")
    args = ap.parse_args(argv)

    default_path = RANK_DIR / "weights.default.json"
    report: dict = {"train": args.train, "eval": args.eval, "modes": {}}
    for mode in ("goal", "nogoal"):
        train, train_counts = load(args.train, mode, args.feats)
        test, test_counts = load(args.eval, mode, args.feats)
        if args.l2 is None:
            l2, search = choose_lambda(train)
        else:
            l2, search = args.l2, {}
        scaled, sd = standardise(train)
        w = fit(scaled, l2) / sd
        default_w = load_weights(default_path, train.names)
        res = {
            "l2": l2,
            "train_steps": int(len(train.n)),
            "train_counts": train_counts,
            "lambda_search_heldout": search,
            "fitted": metrics(w, test, test_counts),
            "default": metrics(default_w, test, test_counts),
            "weights": dict(zip(train.names, np.round(w, 4).tolist())),
        }
        report["modes"][mode] = res
        print(f"[{mode}] l2={l2:g} train {train_counts}")
        print(f"  eval {test_counts}")
        for label in ("fitted", "default"):
            m = res[label]
            print(
                f"  {label:8s} R@1 {m['R@1']:.3f}  R@3 {m['R@3']:.3f}  R@5 {m['R@5']:.3f}  R@10 {m['R@10']:.3f}"
                f"  R@60 {m['R@60']:.3f}  MRR {m['MRR']:.3f}  nll {m['nll']:.3f}"
            )
        if not args.dry_run:
            out = {
                "names": train.names,
                "w": [round(float(x), 6) for x in w],
                "b": 0,
                "fit": {"train": args.train, "l2": l2, "steps": res["train_steps"], "mode": mode},
            }
            (RANK_DIR / f"weights.{mode}.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")

    if not args.dry_run:
        RESULTS.mkdir(parents=True, exist_ok=True)
        (RESULTS / "ranker.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
