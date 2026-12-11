'use client';

import { forwardRef } from 'react';
import type { Mode } from '@halfnod/engine';
import { fieldName } from '../../lib/play/menus';
import { prepareStep, type PackTask } from '../../lib/play/pack';

export interface RunResult {
  mode: Mode;
  auto: boolean;
  steps: number;
  presses: number;
  seconds: number;
  perStep: number[];
  goalSteps: number;
}

const NAME: Record<Mode, string> = { halfnod: 'Halfnod', rowcol: 'Row-column' };

function stepAction(task: PackTask, i: number): string {
  const s = task.steps[i];
  const m = prepareStep(task, i);
  const el = m.targets.length > 0 ? m.cands[m.targets[0]] : null;
  const name = el ? fieldName(el) : 'an element scanners cannot reach';
  if (s.op === 'TYPE') return `Type “${s.value}” into ${name}`;
  if (s.op === 'SELECT') return `Choose “${s.value}” in ${name}`;
  return `Click “${name}”`;
}

interface ResultProps {
  task: PackTask;
  last: RunResult;
  runs: Partial<Record<Mode, RunResult>>;
  onTry(mode: Mode): void;
  onWatch(mode: Mode): void;
  onAgain(): void;
  onPick(): void;
}

/** The end of a run: your steps next to what the benchmark measured for the same task, never mixed up. */
export const ResultCard = forwardRef<HTMLHeadingElement, ResultProps>(function ResultCard({ task, last, runs, onTry, onWatch, onAgain, onPick }, ref) {
  const measured: Record<Mode, number> = { halfnod: task.bench.halfnod, rowcol: task.bench.rowcol };
  const other: Mode = last.mode === 'halfnod' ? 'rowcol' : 'halfnod';
  const modes: Mode[] = ['halfnod', 'rowcol'];
  const who = last.auto ? 'The perfect presser' : 'You';
  return (
    <section className="pl-result" aria-labelledby="pl-result-h">
      <p className="pl-eyebrow">{last.auto ? 'Watched run (auto)' : 'Your run'} · {NAME[last.mode]}</p>
      <h2 id="pl-result-h" ref={ref} tabIndex={-1}>
        {who} finished in <span className="pl-num">{last.steps}</span> steps.
      </h2>
      <p className="pl-result-sub">
        Measured for this task by the benchmark&apos;s perfect presser: Halfnod <b className="pl-num">{measured.halfnod}</b>, standard
        row-column scanning <b className="pl-num">{measured.rowcol}</b>
        {last.mode === 'halfnod' ? ` (both counts include ${last.goalSteps} steps for saying the goal once)` : ''}.
      </p>

      <table className="pl-table">
        <caption className="sr-only">Your runs next to the measured costs</caption>
        <thead>
          <tr>
            <th scope="col">Steps (1 step = 1 highlight position)</th>
            {modes.map((m) => (
              <th key={m} scope="col">
                {NAME[m]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Yours</th>
            {modes.map((m) => (
              <td key={m} className="pl-num">
                {runs[m] ? (
                  <>
                    {runs[m]!.steps}
                    {runs[m]!.auto ? <span className="pl-auto">auto</span> : null}
                  </>
                ) : (
                  <span className="pl-muted">not played</span>
                )}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Your seconds</th>
            {modes.map((m) => (
              <td key={m} className="pl-num">
                {runs[m] ? Math.round(runs[m]!.seconds) : <span className="pl-muted">–</span>}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Your presses</th>
            {modes.map((m) => (
              <td key={m} className="pl-num">
                {runs[m] ? runs[m]!.presses : <span className="pl-muted">–</span>}
              </td>
            ))}
          </tr>
          <tr className="pl-measured">
            <th scope="row">Measured (benchmark)</th>
            {modes.map((m) => (
              <td key={m} className="pl-num">
                {measured[m]}
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      <div className="pl-actions">
        {!runs[other] ? (
          <button type="button" className="pl-btn primary" onClick={() => onTry(other)}>
            {other === 'rowcol' ? 'Try it with standard scanning' : 'Try it with Halfnod'}
          </button>
        ) : null}
        <button type="button" className="pl-btn ghost" onClick={() => onWatch('rowcol')}>
          Watch the row-column run
        </button>
        <button type="button" className="pl-btn ghost" onClick={onAgain}>
          Play again
        </button>
        <button type="button" className="pl-btn ghost" onClick={onPick}>
          Pick another task
        </button>
      </div>

      <details className="pl-steps">
        <summary>Step by step</summary>
        <table className="pl-table">
          <thead>
            <tr>
              <th scope="col">Step</th>
              {modes.map((m) => (
                <th key={m} scope="col">
                  {NAME[m]}: yours / measured
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {last.mode === 'halfnod' || runs.halfnod ? (
              <tr>
                <th scope="row">Say the goal once</th>
                <td className="pl-num">
                  {runs.halfnod ? runs.halfnod.goalSteps : '–'} / {task.sayGoal.voiceSteps}
                </td>
                <td className="pl-num">– / –</td>
              </tr>
            ) : null}
            {task.steps.map((s, i) => (
              <tr key={s.step}>
                <th scope="row">
                  {i + 1}. {stepAction(task, i)}
                  {s.bench.unreachable ? <span className="pl-muted"> (not one scannable item; same charge for both)</span> : null}
                </th>
                {modes.map((m) => (
                  <td key={m} className="pl-num">
                    {runs[m] ? runs[m]!.perStep[i] : '–'} / {s.bench[m]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="pl-fine">
        Yours: every highlight position shown before each of your presses, counted the way the benchmark counts. Measured: a
        perfect presser on the same pages ({task.bench.file}, {task.bench.method} and rowcol, {task.bench.iteration}).
      </p>
    </section>
  );
});
