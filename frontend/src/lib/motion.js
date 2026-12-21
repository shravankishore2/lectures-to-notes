import { flushSync } from "react-dom";

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const scrollBehavior = () => (reducedMotion() ? "auto" : "smooth");

let running = Promise.resolve();

/** Run a state change as a view transition where the browser has them; otherwise just run it. */
export function withTransition(change) {
  if (!document.startViewTransition || reducedMotion()) return change();
  running = document.startViewTransition(() => flushSync(change)).finished.catch(() => {});
}

/** Resolves once no view transition is running, straight away if there isn't one. */
export const afterTransition = () => running;
