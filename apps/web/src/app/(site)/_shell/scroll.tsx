'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A wide table in its own sideways scroller. It is a tab stop only while there is something to scroll to:
 * for someone on a switch every extra stop costs time.
 */
export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = new ResizeObserver(() => setWide(node.scrollWidth > node.clientWidth));
    measure.observe(node);
    return () => measure.disconnect();
  }, []);
  return (
    <div ref={ref} className="scroll" {...(wide ? { tabIndex: 0, role: 'region', 'aria-label': label } : {})}>
      {children}
    </div>
  );
}
