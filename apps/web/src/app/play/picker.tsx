'use client';

import { forwardRef } from 'react';
import { HERO_TASK_ID, groupBySite, type PackIndex } from '../../lib/play/pack';

interface PickerProps {
  index: PackIndex;
  current: string;
  onPick(taskId: string): void;
}

/** The 20 tasks by website, the hero task first, each with the measured costs for both scans. */
export const TaskPicker = forwardRef<HTMLHeadingElement, PickerProps>(function TaskPicker({ index, current, onPick }, ref) {
  const groups = groupBySite(index.tasks, HERO_TASK_ID);
  return (
    <section className="pl-tasks" aria-labelledby="pl-tasks-h">
      <h2 id="pl-tasks-h" ref={ref} tabIndex={-1}>
        Pick a task
      </h2>
      <p className="pl-lede">
        {index.tasks.length} real tasks on websites the model never saw in training (Mind2Web test set). Numbers are scan steps measured
        by the benchmark&apos;s perfect presser: what standard row-column scanning needs, and what Halfnod needs with the goal said once.
      </p>
      {groups.map((g) => (
        <div key={g.site} className="pl-site">
          <h3>{g.site}</h3>
          <ul className="pl-task-list">
            {g.tasks.map((t) => {
              const reachable = t.nSteps - t.unreachableSteps;
              return (
                <li key={t.taskId}>
                  <button
                    type="button"
                    className={`pl-task${t.taskId === current ? ' is-current' : ''}`}
                    aria-current={t.taskId === current ? 'true' : undefined}
                    onClick={() => onPick(t.taskId)}
                  >
                    <span className="pl-task-t">{t.task}</span>
                    <span className="pl-task-m">
                      <span>
                        Row-column <b className="pl-num">{t.bench.rowcol}</b>
                      </span>
                      <span>
                        Halfnod <b className="pl-num">{t.bench.halfnod}</b>
                      </span>
                      <span className="pl-muted">
                        {t.nSteps} steps{t.unreachableSteps > 0 ? `, ${reachable} scannable` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
});
