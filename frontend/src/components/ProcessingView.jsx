import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatElapsed, jobTitle, parseServerDate } from "../lib/format";
import { TickMark, XIcon } from "./Icons.jsx";

const REST = [
  { key: "transcribing", label: "Transcribe the speech" },
  { key: "processing", label: "Write the notes and quiz" },
];
const FILE_STEPS = [{ key: "queued", label: "Wait for a free slot" }, ...REST];
const LINK_STEPS = [FILE_STEPS[0], { key: "downloading", label: "Download the audio" }, ...REST];

const toSeconds = (clock) => clock.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/** The worker reports progress as text ("Transcribing 10:00 / 1:16:03", "(2/5 parts)", "Downloading 43%"). */
export function stageFraction(stage) {
  const pair = /(\d+(?::\d\d)+) \/ (\d+(?::\d\d)+)/.exec(stage || "");
  if (pair) return toSeconds(pair[1]) / (toSeconds(pair[2]) || 1);
  const parts = /\((\d+)\/(\d+) parts\)/.exec(stage || "");
  if (parts) return Number(parts[1]) / (Number(parts[2]) || 1);
  const percent = /(\d+)%/.exec(stage || "");
  return percent ? Number(percent[1]) / 100 : null;
}

export default function ProcessingView({ job, onReset, onCancel, onRetry }) {
  const steps = job.source_url ? LINK_STEPS : FILE_STEPS;
  const cancelled = job.status === "cancelled";
  const failed = job.status === "error" || cancelled;
  const finished = job.status === "done"; // the notes are still on their way
  const running = !failed && !finished;
  const stopping = running && job.cancel_requested;
  const [cancelBusy, setCancelBusy] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const lastStep = useRef(0);
  const found = steps.findIndex((s) => s.key === job.status);
  if (found >= 0) lastStep.current = found;
  const current = lastStep.current;
  const fraction = stageFraction(job.stage);

  const mountedAt = useRef(Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const started = parseServerDate(job.started_at ?? job.created_at)?.getTime() ?? mountedAt.current;
  const clock = formatElapsed(now - started);

  // A job that finishes while you watch keeps the height its progress had, so the title and the library stay put until the notes open.
  const sheet = useRef(null);
  const heights = useRef([]);
  useLayoutEffect(() => {
    if (!finished) heights.current = [...sheet.current.children].map((el) => el.getBoundingClientRect().height);
  });
  const hold = (i) => (finished ? { minHeight: heights.current[i] } : undefined);

  return (
    <section className="wrap">
      <div ref={sheet} className="cornell">
        <div className="cue pb-2 pt-8 md:pb-14 md:pt-14" style={hold(0)}>
          {running && (
            // From an hour up, and again from 100 hours, the time has more digits than the cue column has room for.
            <p className={`course-no tabular-nums ${clock.length > 8 ? "md:text-[length:calc(var(--cue)/4.2)]" : clock.length > 5 ? "md:text-[length:calc(var(--cue)/3.6)]" : ""}`} role="timer" aria-label="Time so far">{clock}</p>
          )}
        </div>
        <div className="note pb-14 md:pt-12" style={hold(1)}>
          <h1 className="max-w-[24ch] break-words font-text text-[2rem] font-semibold leading-[1.08] tracking-[-0.01em] sm:text-[2.8rem]">
            {cancelled ? "Cancelled" : failed ? "That didn't work" : jobTitle(job)}
          </h1>

          {failed ? (
            <div className="mt-5 max-w-[62ch]">
              {cancelled ? (
                <p className="font-text text-[1.16rem] leading-[1.6]">The recording and any partial work have been deleted.</p>
              ) : (
                <>
                  <p role="alert" className="break-words border-l-4 border-pen bg-sheet px-4 py-3">{job.error || "Unknown error"}</p>
                  <p className="mt-4 font-text text-[1.16rem] leading-[1.6]">
                    {job.can_retry
                      ? "The transcript is saved, so the notes can be written again without the recording."
                      : job.source_url ? "Check that the link opens without signing in, or download the file and upload it here." : "Try another file, or a short clip to check that everything is working."}
                  </p>
                </>
              )}
              <div className="mt-6 flex flex-wrap gap-3">
                {job.can_retry && (
                  <button
                    onClick={async () => {
                      setRetryBusy(true);
                      await onRetry(job);
                      setRetryBusy(false);
                    }}
                    disabled={retryBusy}
                    className="btn"
                  >
                    Write the notes again
                  </button>
                )}
                <button onClick={onReset} className={`btn ${job.can_retry ? "btn-quiet" : ""}`}>Choose another lecture</button>
              </div>
            </div>
          ) : finished ? (
            <p role="status" className="arrive mt-8 py-2.5 text-[1.1rem]">Opening your notes</p>
          ) : (
            <>
              <ol className="mt-8 max-w-[560px]">
                {steps.map((s, i) => {
                  const active = i === current;
                  return (
                    <li key={s.key} className={`py-2.5 ${active ? "" : i < current ? "" : "text-ink-2"}`} aria-current={active ? "step" : undefined}>
                      <p className={`flex items-center gap-3 text-[1.1rem] ${active ? "font-semibold" : ""}`}>
                        <span className="flex w-5 justify-center">{i < current ? <TickMark className="h-5 w-5" /> : <span className={`h-2 w-2 ${active ? "bg-ink" : "bg-ink/35"}`} />}</span>
                        {s.label}
                      </p>
                      {active && (
                        <div className="pl-8 pt-3">
                          <div className="h-2.5 overflow-hidden bg-sheet" role="progressbar" aria-label={s.label} aria-valuenow={fraction == null ? undefined : Math.round(fraction * 100)}>
                            {fraction == null ? (
                              <div className="travel h-full bg-ink" />
                            ) : (
                              <div className="h-full origin-left bg-ink transition-transform duration-500 ease-out" style={{ transform: `scaleX(${fraction})` }} />
                            )}
                          </div>
                          <p className="mt-2 min-h-6 text-[15px] tabular-nums text-ink-2">{stopping ? "Stopping after this part" : job.stage}</p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              {!stopping && (
                <button
                  onClick={async () => {
                    setCancelBusy(true);
                    await onCancel(job);
                    setCancelBusy(false);
                  }}
                  disabled={cancelBusy}
                  className="btn btn-quiet mt-6"
                >
                  <XIcon className="h-4 w-4" /> Cancel
                </button>
              )}
              <p className="mt-6 text-[15px] text-ink-2">You can close this tab. The lecture will be in your library when it's done.</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
