const base = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "square" };

export const XIcon = (p) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...base} {...p}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
/** Drawn in one stroke when an answer is marked (pathLength normalises it for the .draw animation). */
export const TickMark = ({ className = "" }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`draw ${className}`} {...base} strokeWidth={3.2}><path pathLength="1" d="M3.5 13.5 9 19.5 20.5 4.5" /></svg>
);
export const PlayMark = ({ className = "" }) => (
  <svg viewBox="0 0 10 12" aria-hidden="true" className={className}><path d="M0 0l10 6-10 6z" fill="currentColor" /></svg>
);
