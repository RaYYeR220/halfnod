'use client';

import { useEffect } from 'react';

/** Sections rise in as they scroll into view. CSS shows them all after a few seconds in any case. */
export function RevealOnScroll() {
  useEffect(() => {
    const nodes = document.querySelectorAll('.site .reveal');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);
  return null;
}
