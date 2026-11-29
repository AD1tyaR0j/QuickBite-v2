// Shared motion primitives so animations feel consistent across the app.
import React, { useEffect, useRef, useState } from 'react';
import { motion, animate, useReducedMotion } from 'framer-motion';

export const spring = { type: 'spring', stiffness: 320, damping: 26 };

// Parent + child variants for staggered lists
export const listVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
};
export const itemVariants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: spring },
};

/** Number that counts up to its value whenever it changes. */
export function AnimatedNumber({ value, prefix = '', duration = 0.8, className = '' }) {
  const ref = useRef(null);
  const from = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const target = Number(value) || 0;
    if (reduce) {
      node.textContent = `${prefix}${target.toLocaleString('en-IN')}`;
      return undefined;
    }
    const controls = animate(from.current, target, {
      duration,
      ease: 'easeOut',
      onUpdate: (v) => { node.textContent = `${prefix}${Math.round(v).toLocaleString('en-IN')}`; },
    });
    from.current = target;
    return () => controls.stop();
  }, [value, prefix, duration, reduce]);
  return <span ref={ref} className={className}>{prefix}0</span>;
}

/** One-shot confetti burst (pure framer-motion, no extra dependency). */
export function ConfettiBurst({ trigger, pieces = 28 }) {
  const reduce = useReducedMotion();
  const [burst, setBurst] = useState(null);
  useEffect(() => {
    if (!trigger || reduce) return undefined;
    const colors = ['#f97316', '#fb923c', '#facc15', '#22c55e', '#ec4899', '#38bdf8'];
    setBurst(Array.from({ length: pieces }, (_, i) => ({
      id: `${Date.now()}-${i}`,
      x: (Math.random() - 0.5) * 320,
      y: -(120 + Math.random() * 220),
      rotate: Math.random() * 540 - 270,
      color: colors[i % colors.length],
      size: 6 + Math.random() * 6,
      round: Math.random() > 0.5,
    })));
    const t = setTimeout(() => setBurst(null), 1800);
    return () => clearTimeout(t);
  }, [trigger, pieces, reduce]);
  if (!burst) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[9998] flex items-center justify-center overflow-hidden">
      {burst.map(p => (
        <motion.span
          key={p.id}
          style={{ width: p.size, height: p.size, background: p.color, borderRadius: p.round ? '50%' : 2 }}
          className="absolute"
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 420], opacity: [1, 1, 0], rotate: p.rotate }}
          transition={{ duration: 1.6, ease: [0.2, 0.7, 0.4, 1] }}
        />
      ))}
    </div>
  );
}
