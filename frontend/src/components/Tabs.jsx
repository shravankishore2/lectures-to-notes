import { useLayoutEffect, useRef, useState } from "react";

/**
 * Text tabs. The underline's leading edge moves first, so it stretches towards where you clicked.
 * onChange(key, byKeys): byKeys is true for the arrow keys, which must leave focus on the tabs.
 */
export default function Tabs({ tabs, value, onChange, label, className = "" }) {
  const row = useRef(null);
  const [bar, setBar] = useState(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = row.current?.querySelector('[aria-selected="true"]');
      if (!el) return;
      const left = el.offsetLeft;
      const right = row.current.offsetWidth - left - el.offsetWidth;
      setBar((prev) => ({ left, right, forward: prev ? left > prev.left : true, moved: !!prev }));
    };
    measure();
    const watch = new ResizeObserver(measure); // also catches the web font arriving
    watch.observe(row.current);
    return () => watch.disconnect();
  }, [value, tabs.length]);

  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const i = tabs.findIndex(([key]) => key === value);
    const next = (i + step + tabs.length) % tabs.length;
    onChange(tabs[next][0], true);
    row.current.querySelectorAll('[role="tab"]')[next].focus();
  };

  return (
    <div ref={row} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={`relative flex gap-6 border-b-[1.5px] border-ink ${className}`}>
      {tabs.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          tabIndex={value === key ? 0 : -1}
          onClick={() => onChange(key, false)}
          className={`min-h-12 whitespace-nowrap font-semibold transition-colors ${value === key ? "text-ink" : "text-ink-2 hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
      {bar && (
        <span
          className="tab-bar"
          style={{
            left: bar.left,
            right: bar.right,
            transition: bar.moved ? `left ${bar.forward ? 300 : 150}ms var(--ease-out), right ${bar.forward ? 150 : 300}ms var(--ease-out)` : "none",
          }}
        />
      )}
    </div>
  );
}
