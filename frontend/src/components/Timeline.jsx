import { useMemo, useRef, useState } from "react";
import { formatClock } from "../lib/format";
import { plainMaths } from "./MathText.jsx";

/** Cues placed by the time they were taught. Older lectures have no times, so those are spaced evenly. */
export function placeCues(cues, duration) {
  const timed = cues.some((c) => c.start != null);
  const last = Math.max(0, ...cues.map((c) => c.start ?? 0));
  const length = timed ? Math.max(duration || 0, last * 1.02) || 1 : Math.max(1, cues.length);
  const points = cues
    .map((c, i) => ({ i, cue: c.cue, start: c.start, t: timed ? c.start : i + 0.5 }))
    .filter((p) => p.t != null)
    .sort((a, b) => a.t - b.t);
  return { points, length, timed };
}

/**
 * A lecture as a line: left is the first minute, right is the last, one tick per cue.
 * `scale` (seconds) draws several lectures to the same scale; `work` is how long processing took, on that scale.
 * Point or drag to read a cue, click to go to it. Works as a slider from the keyboard.
 */
export default function Timeline({ cues, duration, scale, work, here, shown, playhead, onPoint, onPick, tapOnlyPoints = false, label, style }) {
  const line = useRef(null);
  const touch = useRef(false);
  const before = useRef(-1); // what was lit when the pointer went down
  const [pointed, setPointed] = useState(null); // position in `points`
  const { points, length, timed } = useMemo(() => placeCues(cues, duration), [cues, duration]);
  if (!points.length) return null;

  const pct = (t) => `${Math.min(100, (t / length) * 100)}%`;
  const posOf = (cueIndex) => points.findIndex((p) => p.i === cueIndex);
  const lit = pointed ?? (shown != null ? posOf(shown) : -1);
  const cursor = pointed ?? Math.max(0, posOf(here ?? shown ?? points[0].i));

  const nearest = (e) => {
    const box = line.current.getBoundingClientRect();
    const t = ((e.clientX - box.left) / box.width) * length;
    let best = 0;
    points.forEach((p, k) => {
      if (Math.abs(p.t - t) < Math.abs(points[best].t - t)) best = k;
    });
    return best;
  };
  const point = (k) => {
    setPointed(k);
    onPoint?.(k == null ? null : points[k].i);
  };
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (step) point(Math.min(points.length - 1, Math.max(0, cursor + step)));
    else if (e.key === "Home") point(0);
    else if (e.key === "End") point(points.length - 1);
    else if (e.key === "Enter" || e.key === " ") onPick?.(points[cursor].i);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={line}
      className="tl"
      style={{ width: scale ? `${(length / scale) * 100}%` : "100%", ...style }}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={points.length}
      aria-valuenow={cursor + 1}
      aria-valuetext={`${timed ? `${formatClock(points[cursor].start)}, ` : ""}${plainMaths(points[cursor].cue)}`}
      onPointerDown={(e) => {
        touch.current = e.pointerType === "touch";
        before.current = lit;
        point(nearest(e));
      }}
      onPointerMove={(e) => point(nearest(e))}
      // The finger turned out to be scrolling the page, so it didn't choose a cue.
      onPointerCancel={() => point(before.current < 0 ? null : before.current)}
      // For touch this comes right after the finger lifts or the touch is cancelled.
      onPointerLeave={(e) => (e.pointerType !== "touch" || !tapOnlyPoints) && point(null)}
      onClick={(e) => {
        const k = nearest(e);
        if (touch.current && tapOnlyPoints) return;
        onPick?.(points[k].i);
      }}
      onKeyDown={onKeyDown}
      onBlur={() => point(null)}
    >
      <span className="tl-line" />
      {work != null && <span className="tl-work" style={{ width: pct(work) }} />}
      {points.map((p, k) => (
        <span key={p.i} className="tl-tick" data-near={lit >= 0 ? Math.min(3, Math.abs(k - lit)) : 3} style={{ left: pct(p.t) }} />
      ))}
      {here != null && posOf(here) >= 0 && <span className="tl-here" style={{ left: pct(points[posOf(here)].t) }} />}
      {playhead != null && timed && <span className="tl-play" style={{ left: pct(playhead) }} />}
    </div>
  );
}
