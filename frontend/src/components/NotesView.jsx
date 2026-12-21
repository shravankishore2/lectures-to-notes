import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { downloadExport, errorMessage } from "../lib/api";
import { formatClock, formatShortDate, jobTitle, sourceLabel } from "../lib/format";
import { scrollBehavior } from "../lib/motion";
import AskPanel from "./AskPanel.jsx";
import { PlayMark } from "./Icons.jsx";
import MathText from "./MathText.jsx";
import Player from "./Player.jsx";
import Tabs from "./Tabs.jsx";
import Timeline, { placeCues } from "./Timeline.jsx";
import TranscriptPanel from "./TranscriptPanel.jsx";

const cueId = (i) => `cue-${i}`;
const goToCue = (i, behavior = scrollBehavior()) => document.getElementById(cueId(i))?.scrollIntoView({ behavior, block: "start" });

/** How far the page still has to scroll to bring a cue under the lecture line, or as near as the page's end allows. */
function distanceTo(i) {
  const el = document.getElementById(cueId(i));
  const toTop = el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).scrollMarginTop);
  return Math.abs(Math.min(toTop, document.documentElement.scrollHeight - window.innerHeight - window.scrollY));
}

/** Index of the cue that sits just under the sticky lecture line, or the one just picked until the reader scrolls. */
function useCueInView(count, enabled, startAt) {
  const [here, setHere] = useState(startAt ?? 0);
  const picked = useRef(startAt == null ? null : { i: startAt, left: Infinity });
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (picked.current) {
        // Going to a cue only ever brings it closer, so a scroll that takes it further away is the reader's.
        const left = distanceTo(picked.current.i);
        if (left <= picked.current.left + 2) {
          picked.current.left = Math.min(left, picked.current.left);
          return;
        }
        picked.current = null;
      }
      let best = 0;
      for (let i = 0; i < count; i++) {
        const el = document.getElementById(cueId(i));
        if (el && el.getBoundingClientRect().top < 190) best = i;
        else break;
      }
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      setHere(atEnd ? count - 1 : best);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [count, enabled]);
  const hold = (i) => {
    picked.current = { i, left: Infinity };
    setHere(i);
  };
  return [here, hold];
}

/** The lecture line, pinned while you read. Scrolls the sheet; shows where you are and where the video is. */
function LectureLine({ notes, duration, work, time, tab, startAt, onPick, named }) {
  const [here, hold] = useCueInView(notes.cornell_notes.length, tab === "notes", startAt);
  const [pointed, setPointed] = useState(null);
  const i = pointed ?? here;
  const cue = notes.cornell_notes[i];
  return (
    <div className="sticky top-0 z-30 border-b-[1.5px] border-ink bg-cover print:hidden">
      <div className="wrap">
        <div className="cornell">
          <p className="cue hidden self-end pb-3 text-sm text-ink-2 md:block">
            Cue {i + 1} of {notes.cornell_notes.length}
          </p>
          <div className="note pb-2 pt-1.5">
            <Timeline
              cues={notes.cornell_notes}
              duration={duration}
              work={work}
              here={here}
              playhead={time}
              onPoint={setPointed}
              onPick={(k) => {
                hold(k);
                onPick(k);
              }}
              label="Lecture timeline"
              style={named ? { viewTransitionName: "lecture-line" } : undefined}
            />
            <p className="truncate text-[15px]">
              {cue.start != null && <span className="mr-2.5 font-semibold tabular-nums">{formatClock(cue.start)}</span>}
              <MathText>{cue.cue}</MathText>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

const CueRow = memo(function CueRow({ n, i, state, wait, now, canSeek, onSeek, onReveal }) {
  const covered = state === "covered";
  return (
    <div id={cueId(i)} className="cornell keep scroll-mt-28">
      <div className="cue pb-1 pt-7 md:pb-7">
        <h3 className="font-text text-[1.22rem] font-bold leading-[1.28]">
          <MathText>{n.cue}</MathText>
        </h3>
        {n.start != null &&
          (canSeek ? (
            <button
              onClick={() => onSeek(n.start)}
              aria-label={`Play the lecture from ${formatClock(n.start)}`}
              className="-ml-1 mt-1 inline-flex min-h-8 items-center gap-2 px-1 text-[15px] font-semibold tabular-nums hover:underline hover:underline-offset-4 print:min-h-0 print:font-normal"
            >
              <PlayMark className="h-2.5 print:hidden" /> {formatClock(n.start)}
            </button>
          ) : (
            <p className="mt-1.5 text-[15px] tabular-nums text-ink-3">{formatClock(n.start)}</p>
          ))}
      </div>
      <div className="note now pb-7 pt-1 md:pt-7" data-now={now}>
        <p className="max-w-[62ch] font-text text-[1.16rem] leading-[1.6]" aria-hidden={covered || undefined}>
          <MathText>{n.note}</MathText>
        </p>
        <button className="slip" data-state={state} style={{ "--wait": `${wait}ms` }} tabIndex={covered ? 0 : -1} aria-hidden={!covered} onClick={() => onReveal(i)}>
          Show the answer
        </button>
      </div>
    </div>
  );
});

/**
 * Optional `job` extras, used by the demo: code (course number), heading, credit (node), duration, work (seconds).
 * `startAt` opens the sheet at a cue. `askable` is false where there's no backend to answer questions.
 */
export default function NotesView({ notes, job, onQuiz, onError, startAt = null, named = false, askable = true, back = null }) {
  const [tab, setTab] = useState("notes");
  const [chat, setChat] = useState([]);
  const [recall, setRecall] = useState(false);
  const [revealed, setRevealed] = useState(() => new Set());
  const [firstCovered, setFirstCovered] = useState(0);
  const [time, setTime] = useState(null);
  const [playerLength, setPlayerLength] = useState(null);
  const player = useRef(null);
  const canSeek = !!(job.youtube_id || job.has_audio);
  const total = notes.cornell_notes.length;
  const questions = notes.mcqs.length;
  const duration = job.duration ?? playerLength;

  useEffect(() => {
    setTab("notes");
    setChat([]);
    setTime(null);
    setRecall(false);
    setRevealed(new Set());
  }, [job.job_id]);

  useLayoutEffect(() => {
    if (startAt != null) goToCue(startAt, "auto");
  }, [job.job_id, startAt]);

  const seek = useCallback((t) => player.current?.seek(t), []);
  const reveal = useCallback((i) => setRevealed((prev) => new Set(prev).add(i)), []);
  const onTime = useCallback((t, length) => {
    setTime(t);
    if (length > 0) setPlayerLength(length);
  }, []);

  const { points, timed } = useMemo(() => placeCues(notes.cornell_notes, duration), [notes, duration]);
  const nowCue = timed && time != null ? points.findLast((p) => p.t <= time + 0.5)?.i : null;

  const setRecallMode = (on) => {
    // Covers come down the sheet in reading order, starting from the first row on screen.
    const first = notes.cornell_notes.findIndex((_, i) => document.getElementById(cueId(i))?.getBoundingClientRect().bottom > 0);
    setFirstCovered(Math.max(0, first));
    setRevealed(new Set());
    setRecall(on);
  };

  const pickCue = (i) => {
    if (tab === "notes") return goToCue(i);
    setTab("notes");
    requestAnimationFrame(() => requestAnimationFrame(() => goToCue(i)));
  };

  const download = (kind) => downloadExport(job.job_id, kind).catch((e) => onError?.(errorMessage(e)));
  const exportPdf = () => {
    const prev = document.title;
    document.title = heading;
    window.print();
    document.title = prev;
  };

  const heading = job.heading || notes.topic;
  const src = sourceLabel(job.source_url);
  const subtitle = !job.heading && job.filename && jobTitle({ filename: job.filename }) !== heading ? jobTitle({ filename: job.filename }) : null;
  const tabs = [["notes", "Notes"], ["transcript", "Transcript"], ...(askable ? [["ask", "Ask a question"]] : [])];

  return (
    <>
      <header className="wrap">
        <div className="cornell">
          <div className="cue flex items-end justify-between gap-6 pb-5 pt-6 md:flex-col md:items-start md:pb-8 md:pt-10">
            {job.code ? (
              <p className="course-no" style={named ? { viewTransitionName: "lecture-no", width: "fit-content" } : undefined}>{job.code}</p>
            ) : (
              <p className="text-[15px] text-ink-2">{formatShortDate(job.created_at)}</p>
            )}
            {back && <div className="print:hidden">{back}</div>}
          </div>
          <div className="note pb-8 md:pt-10">
            <h1
              className="max-w-[21ch] text-balance font-text text-[2.3rem] font-semibold leading-[1.06] tracking-[-0.012em] sm:text-[3.1rem]"
              style={named ? { viewTransitionName: "lecture-title", width: "fit-content" } : undefined}
            >
              <MathText>{heading}</MathText>
            </h1>
            {subtitle && <p className="mt-3 max-w-[60ch] truncate text-ink-2">{subtitle}</p>}
            {job.credit ||
              (job.source_url && (
                <p className="mt-3 text-[15px] print:hidden">
                  <a href={job.source_url} target="_blank" rel="noreferrer" className="link">Open on {src}</a>
                </p>
              ))}
          </div>
        </div>
      </header>

      {total > 0 && <LectureLine key={job.job_id} notes={notes} duration={duration} work={job.work} time={time} tab={tab} startAt={startAt} onPick={pickCue} named={named} />}

      <div className="bg-sheet">
        <div className="wrap grid lg:grid-cols-[minmax(0,1fr)_270px] lg:gap-9 xl:grid-cols-[minmax(0,1fr)_300px]">
          <aside className="gap-9 pb-2 pt-6 max-lg:md:grid max-lg:md:grid-cols-2 max-lg:md:pb-8 max-lg:md:pt-8 lg:sticky lg:top-[92px] lg:col-start-2 lg:row-start-1 lg:self-start lg:pb-8 lg:pt-8 print:hidden">
            {canSeek && <div className="mb-5 max-lg:md:mb-0"><Player ref={player} job={job} onTime={onTime} /></div>}
            <div className="space-y-5">
            {questions > 0 && <button onClick={onQuiz} className="btn w-full">Take the quiz ({questions} {questions === 1 ? "question" : "questions"})</button>}
            {total > 0 && (
              <div>
                <div className="flex items-center justify-between gap-4">
                  <span id="recall-label" className="font-semibold">Cover the notes</span>
                  <button role="switch" aria-checked={recall} aria-labelledby="recall-label" aria-describedby="recall-help" onClick={() => setRecallMode(!recall)} className="switch">
                    <span />
                  </button>
                </div>
                <p id="recall-help" className="mt-1.5 text-[15px] leading-snug text-ink-2" aria-live="polite">
                  {recall ? `${revealed.size} of ${total} uncovered.` : "Answer each question from memory, then check."}
                </p>
              </div>
            )}
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[15px]">
              <span className="font-semibold">Save as</span>
              <button onClick={exportPdf} className="link min-h-8">PDF</button>
              <button onClick={() => download("markdown")} className="link min-h-8">Markdown</button>
              {total + questions > 0 && <button onClick={() => download("anki")} title="Flashcards. In Anki, choose File, then Import." className="link min-h-8">Anki cards</button>}
            </p>
            </div>
          </aside>

          <div className="flex min-w-0 flex-col lg:col-start-1 lg:row-start-1">
            <div className="cornell print:hidden">
              <div className="cue hidden md:block" />
              <div className="note pt-3">
                <Tabs tabs={tabs} value={tab} onChange={setTab} label="Lecture views" />
              </div>
            </div>

            {/* A PDF is always the notes, whichever tab it's saved from. */}
            <div className="print:hidden">
              {tab === "transcript" && <TranscriptPanel jobId={job.job_id} canSeek={canSeek} onSeek={seek} time={time} underLine={total > 0} />}
              {tab === "ask" && <AskPanel jobId={job.job_id} notes={notes} chat={chat} setChat={setChat} canSeek={canSeek} onSeek={seek} />}
            </div>

            <article className={tab === "notes" ? "" : "hidden print:block"}>
              {notes.cornell_notes.map((n, i) => {
                const state = !recall ? "off" : revealed.has(i) ? "open" : "covered";
                return (
                  <CueRow
                    key={i}
                    n={n}
                    i={i}
                    state={state}
                    wait={state === "covered" ? Math.min(8, Math.max(0, i - firstCovered)) * 45 : 0}
                    now={nowCue === i}
                    canSeek={canSeek}
                    onSeek={seek}
                    onReveal={reveal}
                  />
                );
              })}
              {!total && (
                <div className="cornell">
                  <div className="cue hidden md:block" />
                  <p className="note pb-16 pt-6">No notes could be made from this recording. The transcript shows what Whisper heard.</p>
                </div>
              )}
              {notes.summary && (
                <section className="keep border-t-[1.5px] border-ink pb-16 pt-7">
                  <h2 className="font-semibold">Summary</h2>
                  <p className="mt-2 max-w-[68ch] font-text text-[1.3rem] leading-[1.5]"><MathText>{notes.summary}</MathText></p>
                </section>
              )}
            </article>

            {(tab !== "notes" || !notes.summary) && <div className="cornell flex-1 print:hidden"><div className="cue hidden md:block" /><div className="note" /></div>}
          </div>
        </div>
      </div>
    </>
  );
}
