'use client';

import { useLayoutEffect, useRef } from 'react';
import type { Mode, ScanItem } from '@halfnod/engine';
import { ITEM } from '../../lib/play/menus';
import { leavesOf, type PlayView } from '../../lib/play/session';

interface PanelProps {
  mode: Mode;
  goal: string;
  view: PlayView | null;
  note: string | null;
  reduced: boolean;
  auto: boolean;
  /** Shown in the panel on phones, where the counters above the page are scrolled away. */
  counts?: { steps: number; presses: number };
}

function Item({ item, litId, cls, caption }: { item: ScanItem; litId: string | null; cls: string; caption?: string }) {
  const lit = item.id === litId;
  const n = item.children && item.children.length > 0 ? leavesOf(item).length : 0;
  return (
    <li className={`pl-it ${cls}${lit ? ' is-lit' : ''}`} aria-current={lit ? 'true' : undefined} data-id={item.id}>
      {caption ? <span className="pl-it-cap">{caption}</span> : null}
      <span className={n > 0 ? 'pl-it-l opens' : 'pl-it-l'}>{item.label}</span>
      {n > 1 ? <span className="pl-it-n">{n}</span> : null}
      <span className="pl-now">Now</span>
    </li>
  );
}

function Keyboard({ view, litId }: { view: PlayView; litId: string | null }) {
  const top = view.keyboardTop ?? [];
  const comps = top.filter((it) => it.kind === 'key');
  const letters = top.find((it) => it.id === ITEM.kbLetters);
  const rows = letters?.children ?? top.filter((it) => it.id.startsWith('kb:row:'));
  const tail = top.filter((it) => it.kind === 'command');
  return (
    <div className="pl-kb-wrap">
      <div className="pl-buffer" aria-label={`Typed so far: ${view.buffer || 'nothing'}`}>
        <span className="pl-buffer-t">{view.buffer}</span>
        <span className="pl-caret" aria-hidden="true" />
      </div>
      <p className="pl-kb-need">
        The task needs: <b>{view.value}</b>
      </p>
      {comps.length > 0 ? (
        <ul className="pl-list" aria-label="Word completions">
          {comps.map((it) => (
            <Item key={it.id} item={it} litId={litId} cls="pl-chip" />
          ))}
        </ul>
      ) : null}
      <div className={`pl-kb${letters && letters.id === litId ? ' is-lit' : ''}`} aria-label="Scanning keyboard" role="group">
        {rows.map((row) => {
          const open = view.openRow === row.id;
          return (
            <ul
              key={row.id}
              className={`pl-kb-row${row.id === litId ? ' is-lit' : ''}${open ? ' is-open' : view.openRow ? ' is-dim' : ''}`}
              aria-current={row.id === litId ? 'true' : undefined}
            >
              {(row.children ?? []).map((k) => (
                <Item key={k.id} item={k} litId={open ? litId : null} cls="pl-key" />
              ))}
            </ul>
          );
        })}
        {letters ? <span className="pl-kb-now pl-now">Now</span> : null}
      </div>
      <ul className="pl-list pl-cmds">
        {tail.map((it) => (
          <Item key={it.id} item={it} litId={litId} cls="pl-cmd" />
        ))}
      </ul>
    </div>
  );
}

/** The panel, as the extension draws it: status, goal, where you are, the cards, the page items, the commands. */
export function Panel({ mode, goal, view, note, reduced, auto, counts }: PanelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const items = view?.items ?? [];
  const litId = view && view.lit >= 0 ? (items[view.lit]?.id ?? null) : null;

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || !litId) return;
    const node = panel.querySelector<HTMLElement>('.is-lit');
    if (!node || panel.scrollHeight <= panel.clientHeight + 1) return;
    // Only the panel scrolls: the page itself never moves under the person.
    const p = panel.getBoundingClientRect();
    const r = node.getBoundingClientRect();
    const by = r.top < p.top + 8 ? r.top - (p.top + 8) : r.bottom > p.bottom - 8 ? r.bottom - (p.bottom - 8) : 0;
    if (by !== 0) panel.scrollBy({ top: by, behavior: reduced ? 'auto' : 'smooth' });
  }, [litId, view?.startedAt, reduced]);

  const values = items.filter((it) => it.kind === 'value');
  const rest = items.filter((it) => it.kind !== 'value' && it.kind !== 'command');
  const commands = items.filter((it) => it.kind === 'command');
  const flow = view?.flow ?? 'main';

  return (
    <div
      ref={ref}
      className={`pl-panel${view?.paused ? ' is-paused' : ''}`}
      data-flow={flow}
      // It scrolls when the list is long, so the keyboard has to be able to get to it.
      tabIndex={0}
      role="group"
      aria-label="Halfnod panel"
    >
      <div className="pl-p-status">
        <span className="pl-p-brand">Halfnod</span>
        <span>{mode === 'halfnod' ? 'Halfnod scan' : 'Row-column scan'} · 1 switch</span>
        {auto ? <span className="pl-auto">auto</span> : null}
        {counts ? (
          <span className="pl-p-count" aria-hidden="true">
            Steps <b className="pl-num">{counts.steps}</b> · presses <b className="pl-num">{counts.presses}</b>
          </span>
        ) : null}
      </div>
      <p className={mode === 'halfnod' ? 'pl-p-goal has-goal' : 'pl-p-goal'}>
        {mode === 'halfnod' ? (
          <>
            Goal, said once: <span className="pl-p-goal-t">{goal}</span>
          </>
        ) : (
          'No goal: standard scanning knows nothing about the task'
        )}
      </p>
      {view?.title ? <p className="pl-p-crumb">{view.title}</p> : null}
      {note ? <p className="pl-p-note">{note}</p> : null}
      {flow === 'keyboard' && view ? (
        <Keyboard view={view} litId={litId} />
      ) : (
        <>
          {values.length > 0 ? (
            <ul className="pl-values" aria-label="Suggested">
              {values.map((it) => (
                <Item key={it.id} item={it} litId={litId} cls="pl-vcard" caption="Suggested" />
              ))}
            </ul>
          ) : null}
          {rest.length > 0 ? (
            <ul className="pl-list" aria-label={flow === 'chips' || flow === 'options' ? 'Choices' : 'On the page'}>
              {rest.map((it) => (
                <Item key={it.id} item={it} litId={litId} cls={it.kind === 'chip' ? 'pl-chip' : 'pl-pill'} />
              ))}
            </ul>
          ) : null}
          {commands.length > 0 ? (
            <ul className={rest.length > 0 || values.length > 0 ? 'pl-list pl-cmds' : 'pl-list'} aria-label="Commands">
              {commands.map((it) => (
                <Item key={it.id} item={it} litId={litId} cls="pl-cmd" />
              ))}
            </ul>
          ) : null}
        </>
      )}
      <p className="pl-p-hint">Space: select · hold Space: back · Esc: leave</p>
    </div>
  );
}
