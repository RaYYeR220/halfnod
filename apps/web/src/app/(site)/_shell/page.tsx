import type { ReactNode } from 'react';

/** The top of a reading page. */
export function PageHead({ title, tag, children }: { title: string; tag?: string; children: ReactNode }) {
  return (
    <header className="page-head">
      <div className="wrap">
        {tag ? <p className="pending">{tag}</p> : null}
        <h1>{title}</h1>
        <p className="lede">{children}</p>
      </div>
    </header>
  );
}

/** One topic: its name and a note on the left, the substance on the right. */
export function Block({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="block" id={id} aria-labelledby={`${id}-h`}>
      <div className="wrap">
        <div className="aside">
          <h2 id={`${id}-h`}>{title}</h2>
          {note ? <p>{note}</p> : null}
        </div>
        <div>{children}</div>
      </div>
    </section>
  );
}

/** A table that scrolls sideways on narrow screens, reachable by keyboard when it does. */
export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label={label}>
      {children}
    </div>
  );
}
