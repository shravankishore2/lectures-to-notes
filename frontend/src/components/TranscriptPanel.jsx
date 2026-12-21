import { useEffect, useMemo, useState } from "react";
import { errorMessage, getTranscript } from "../lib/api";
import { formatClock } from "../lib/format";
import { PlayMark } from "./Icons.jsx";

function highlight(text, q) {
  if (!q) return text;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

/** `underLine`: the lecture line is pinned above, so the search box has to stop below it. */
export default function TranscriptPanel({ jobId, canSeek, onSeek, time, underLine }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    getTranscript(jobId).then(setData).catch((e) => setError(errorMessage(e)));
  }, [jobId]);

  const q = query.trim();
  const rows = useMemo(() => {
    if (!data) return [];
    return q ? data.segments.filter((s) => s.text.toLowerCase().includes(q.toLowerCase())) : data.segments;
  }, [data, q]);
  const now = time == null || !data ? null : data.segments.findLast((s) => s.start <= time);

  return (
    <div>
      <div className={`cornell sticky z-10 bg-sheet ${underLine ? "top-[86px]" : "top-0"}`}>
        <p className="cue hidden self-center text-[15px] text-ink-2 md:block" aria-live="polite">
          {data && (q ? `${rows.length} ${rows.length === 1 ? "line" : "lines"} found` : `${data.segments.length} lines`)}
        </p>
        <div className="note py-4">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search what was said" aria-label="Search the transcript" className="field" />
        </div>
      </div>

      {error ? (
        <div className="cornell"><div className="cue hidden md:block" /><p className="note pb-16 pt-4 text-pen">{error}</p></div>
      ) : data && !rows.length ? (
        <div className="cornell"><div className="cue hidden md:block" /><p className="note pb-16 pt-4">“{q}” wasn't said in this lecture, or Whisper heard it differently.</p></div>
      ) : (
        <ol className="pb-16 md:pb-0">
          {!data && <li className="cornell"><div className="cue hidden md:block" /><p className="note min-h-[50vh] pt-4 text-ink-3">Loading the transcript</p></li>}
          {rows.map((s, i) => (
            <li key={`${s.start}-${i}`} className={`cornell ${canSeek ? "max-md:grid-cols-[80px_minmax(0,1fr)]" : "max-md:grid-cols-[64px_minmax(0,1fr)]"}`}>
              <div className="cue md:text-right">
                {canSeek ? (
                  <button onClick={() => onSeek(s.start)} aria-label={`Play from ${formatClock(s.start)}`} className="inline-flex min-h-8 items-center gap-2 text-[15px] font-semibold tabular-nums hover:underline hover:underline-offset-4">
                    <PlayMark className="h-2.5" /> {formatClock(s.start)}
                  </button>
                ) : (
                  <span className="text-[15px] tabular-nums text-ink-3">{formatClock(s.start)}</span>
                )}
              </div>
              <p className="note now py-0.5 font-text text-[1.12rem] leading-[1.6]" data-now={now === s}>{highlight(s.text, q)}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
