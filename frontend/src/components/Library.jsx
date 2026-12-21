import { useState } from "react";
import { formatDay, formatTime, jobTitle, sourceLabel } from "../lib/format";
import { reducedMotion } from "../lib/motion";

const STATUS = {
  error: "Failed",
  cancelled: "Cancelled",
  queued: "Waiting to start",
  downloading: "Downloading",
  transcribing: "Transcribing",
  processing: "Writing notes",
};

function Row({ job, active, onOpen, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const src = sourceLabel(job.source_url);
  const inFlight = !["done", "error", "cancelled"].includes(job.status);
  const status = STATUS[job.status];
  const title = jobTitle(job);

  // Not on the second half of a double click: after "Delete for good" that lands on the next row, which has just moved up.
  const open = (e) => e.detail < 2 && onOpen(job);

  // onDelete takes a deleted lecture out of the list, so only a row that couldn't be deleted is still here to open up again.
  const remove = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => Promise.resolve(onDelete(job)).finally(() => setLeaving(false)), reducedMotion() ? 0 : 220);
  };

  return (
    <li className="opens row-collapse" data-leaving={leaving}>
      <div>
        {/* Catches clicks anywhere on the row, except while it is asking about deletion. */}
        {!confirming && <button onClick={open} className="absolute inset-0" tabIndex={-1} aria-hidden="true" />}
        <div className="cornell" aria-current={active || undefined}>
          <p className="cue pt-4 text-[15px] text-ink-2 md:py-5">
            {formatDay(job.created_at)}, {formatTime(job.created_at)}
          </p>
          <div className={`note flex flex-wrap items-start justify-between gap-x-6 gap-y-2 pb-4 pt-0.5 md:py-4 ${active ? "md:shadow-[inset_5px_0_0_var(--color-ink)]" : ""}`}>
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="break-words font-text text-[1.35rem] font-semibold leading-tight">{title}</h3>
              <p className="mt-1 truncate text-[15px] text-ink-2">
                {status && <span className={`font-semibold ${job.status === "error" ? "text-pen" : "text-ink"}`}>{status}. </span>}
                {src ? (job.topic ? `${src}, ${job.filename}` : job.source_url) : job.filename}
              </p>
            </div>
            <div className="relative flex min-h-9 items-center gap-5 text-[15px]">
              {confirming ? (
                <>
                  <button onClick={remove} className="font-semibold text-pen underline underline-offset-4" autoFocus>{inFlight ? "Stop and delete" : "Delete for good"}</button>
                  <button onClick={() => setConfirming(false)} className="link">Keep</button>
                </>
              ) : (
                <>
                  <button onClick={open} className="btn btn-quiet min-h-10" aria-label={`Open ${title}`}>Open</button>
                  <button onClick={() => setConfirming(true)} className="link min-h-10 text-ink-2 hover:text-ink" aria-label={`Delete ${title}`}>Delete</button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

export default function Library({ jobs, activeId, onOpen, onDelete }) {
  return (
    <section id="library" className="scroll-mt-4 border-y-[1.5px] border-ink bg-sheet print:hidden">
      <div className="wrap">
        <div className="cornell">
          <h2 className="cue pb-2 pt-7 font-text text-[1.3rem] font-bold md:pb-5">Your lectures</h2>
          <p className="note pb-3 md:pb-5 md:pt-8">{jobs.length ? "" : "None yet. The first one you add will be listed here."}</p>
        </div>
        <ul className="md:pb-0">
          {jobs.map((j) => (
            <Row key={j.job_id} job={j} active={j.job_id === activeId} onOpen={onOpen} onDelete={onDelete} />
          ))}
        </ul>
        <div className="cornell h-6"><div className="cue hidden md:block" /><div className="note hidden md:block" /></div>
      </div>
    </section>
  );
}
