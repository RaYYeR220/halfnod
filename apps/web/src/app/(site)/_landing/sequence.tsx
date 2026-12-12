'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A small picture with states: it rests on its last state (what the server renders), plays once when it
 * scrolls into view, and can be replayed. Under reduced motion nothing plays; the button steps instead.
 */
export function useSequence(delays: readonly number[]) {
  const last = delays.length;
  const host = useRef<HTMLDivElement | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [state, setState] = useState(last);
  const [played, setPlayed] = useState(false);
  const [reduced, setReduced] = useState(false);

  const stop = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  const play = useCallback(() => {
    stop();
    setPlayed(true);
    setState(0);
    let t = 0;
    timers.current = delays.map((d, i) => setTimeout(() => setState(i + 1), (t += d)));
  }, [delays, stop]);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setReduced(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        play();
      },
      { threshold: 0.55 },
    );
    io.observe(node);
    return () => {
      io.disconnect();
      stop();
    };
  }, [play, stop]);

  const advance = useCallback(() => (reduced ? setState((s) => (s + 1) % (last + 1)) : play()), [reduced, last, play]);
  return { host, state, last, animate: played && !reduced, reduced, advance };
}

export function ReplayButton({ reduced, advance, picture }: { reduced: boolean; advance: () => void; picture: string }) {
  return (
    <button type="button" className="replay js-only" onClick={advance}>
      {reduced ? 'Step' : 'Replay'}
      <span className="sr-only">{reduced ? ` through the picture: ${picture}` : ` the picture: ${picture}`}</span>
    </button>
  );
}
