import { memo, useEffect, useRef, useState } from 'react';

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@%&#$!?<>+=~';

function FlapChar({ target, delay = 0, className = '' }: { target: string; delay?: number; className?: string }) {
  const [ch, setCh] = useState(target);
  const [flipping, setFlipping] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (target === ' ') { setCh(' '); return; }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { setCh(target); return; }

    const flips = 3 + Math.floor(Math.random() * 5);
    for (let i = 0; i < flips; i++) {
      timers.current.push(setTimeout(() => {
        setCh(CHARS[Math.floor(Math.random() * CHARS.length)]);
        setFlipping(true);
        setTimeout(() => setFlipping(false), 110);
      }, delay + i * 70));
    }
    timers.current.push(setTimeout(() => { setCh(target); setFlipping(true); setTimeout(() => setFlipping(false), 110); }, delay + flips * 70));
    return () => timers.current.forEach(clearTimeout);
  }, [target, delay]);

  return (
    <span className={`flap-char ${flipping ? 'flap-char--flipping' : ''} ${target === ' ' ? 'flap-char--blank' : ''} ${className}`}>
      {ch === ' ' ? ' ' : ch}
    </span>
  );
}

/** Split-flap animated text — re-flips whenever `text` changes. */
export const FlapText = memo(function FlapText({
  text, stagger = 28, className = '',
}: { text: string; stagger?: number; className?: string }) {
  return (
    <span className={className} aria-label={text}>
      {text.split('').map((c, i) => (
        <FlapChar key={`${i}-${c}`} target={c.toUpperCase()} delay={i * stagger} />
      ))}
    </span>
  );
});
