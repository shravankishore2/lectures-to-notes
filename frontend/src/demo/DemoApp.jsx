import { useEffect, useRef, useState } from "react";
import MathText from "../components/MathText.jsx";
import Nav from "../components/Nav.jsx";
import NotesView from "../components/NotesView.jsx";
import QA from "../components/QA.jsx";
import QuizModal from "../components/QuizModal.jsx";
import Timeline from "../components/Timeline.jsx";
import { formatClock, formatSpan } from "../lib/format";
import { scrollBehavior, withTransition } from "../lib/motion";
import { LECTURES } from "./lectures.js";

const REPO_URL = "https://github.com/shravankishore2/lectures-to-notes";
const LONGEST = Math.max(...LECTURES.map((l) => l.data.transcript.duration));

const slugFromHash = () => new URLSearchParams(window.location.hash.slice(1)).get("lecture");
const hrefFor = (slug) => (slug ? `#lecture=${slug}` : window.location.pathname + window.location.search); // keeps the ?k= guest key
const isPlainClick = (e) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);

let lineHasRun = false; // the lines draw themselves once per visit, not on every return to the gallery

const External = ({ href, children, rel = "" }) => (
  <a href={href} target="_blank" rel={`noreferrer ${rel}`.trim()} className="link relative">{children}</a>
);

/** Attribution each lecture's licence asks for: who, what, where from, which licence. */
function Attribution({ lecture }) {
  return (
    <>
      {lecture.instructor}, {lecture.course}. From <External href={lecture.ocw_url}>MIT OpenCourseWare</External>,{" "}
      <External href={lecture.licence.url} rel="license">{lecture.licence.name}</External>.
    </>
  );
}

function LectureRow({ lecture, onOpen, named, run }) {
  const { notes, transcript, processing } = lecture.data;
  // Stays on the last cue pointed at, so the question is still there when you move to it, tab to it or tap it.
  const [shown, setShown] = useState(lecture.preview);
  const cue = notes.cornell_notes[shown];
  const open = (i) => (e) => {
    if (e && !isPlainClick(e)) return;
    e?.preventDefault();
    onOpen(lecture.slug, i);
  };
  const openButton = (className) => (
    <a href={hrefFor(lecture.slug)} onClick={open(null)} className={`btn relative ${className}`} aria-label={`Open the notes for ${lecture.title}`}>Open the notes</a>
  );

  return (
    <li className="opens cornell">
      {/* Catches clicks anywhere on the row; the controls after it sit on top. Keyboard users get the button. */}
      <a href={hrefFor(lecture.slug)} onClick={open(null)} className="absolute inset-0" tabIndex={-1} aria-hidden="true" />
      <div className="cue pb-3 pt-9 md:pb-12">
        <p className="course-no" style={named ? { viewTransitionName: "lecture-no", width: "fit-content" } : undefined}>{lecture.code}</p>
        {openButton("mt-7 hidden md:inline-flex")}
      </div>
      <div className="note pb-10 md:pb-12 md:pt-8">
        <h2 className="font-text text-[1.9rem] font-semibold leading-[1.08] tracking-[-0.01em] sm:text-[2.5rem]" style={named ? { viewTransitionName: "lecture-title", width: "fit-content" } : undefined}>
          {lecture.title}
        </h2>
        <p className="mt-2 text-[15px] text-ink-2"><Attribution lecture={lecture} /></p>

        <div className={run ? "run mt-4" : "mt-4"}>
          <Timeline
            cues={notes.cornell_notes}
            duration={transcript.duration}
            scale={LONGEST}
            work={processing?.seconds}
            shown={shown}
            onPoint={(i) => i != null && setShown(i)}
            onPick={(i) => onOpen(lecture.slug, i)}
            tapOnlyPoints
            label={`Cues in ${lecture.title}, by time`}
            style={named ? { viewTransitionName: "lecture-line" } : undefined}
          />
        </div>
        <p className="mt-1.5 min-h-[3.2rem] max-w-[62ch] font-text text-[1.2rem] leading-[1.35] sm:min-h-0">
          {/* inline-block: otherwise a click between two lines of the question misses it and opens the lecture at the top. */}
          <a href={hrefFor(lecture.slug)} onClick={open(shown)} className="group relative inline-block">
            <span className="mr-2.5 font-sans text-[1rem] font-semibold tabular-nums">{formatClock(cue.start)}</span>
            <span className="underline decoration-1 underline-offset-4 group-hover:decoration-2"><MathText>{cue.cue}</MathText></span>
          </a>
        </p>
        <p className="mt-4 text-[15px] text-ink-2">
          {formatSpan(transcript.duration)} of lecture{processing && <>, processed in {formatSpan(processing.seconds)}</>}. {notes.cornell_notes.length} cues and {notes.mcqs.length} quiz questions.
        </p>
        {openButton("mt-5 w-full sm:w-auto md:hidden")}
      </div>
    </li>
  );
}

function Gallery({ onOpen, lastSlug }) {
  const [run, setRun] = useState(!lineHasRun);
  useEffect(() => {
    lineHasRun = true;
    const t = setTimeout(() => setRun(false), 1600);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      <section className="wrap">
        <div className="cornell">
          <div className="cue hidden md:block" />
          <div className="note pb-8 pt-8 md:pb-12 md:pt-14">
            <h1 className="max-w-[27ch] text-balance font-text text-[2.6rem] font-semibold leading-[1.03] tracking-[-0.015em] sm:text-[4rem]">Three MIT lectures, written up as Cornell notes</h1>
            <div className="mt-6 grid gap-x-10 gap-y-3 font-text text-[1.22rem] leading-[1.5] lg:grid-cols-2 [&>p]:max-w-[58ch]">
              <p>Each recording went through the app once on a laptop. Whisper transcribed it, then Gemini wrote the questions, notes, summary and quiz.</p>
              <p>The lines are drawn to scale. Every tick is a question from that moment of the lecture: pick one to read it. The thick part at the start is the processing time.</p>
            </div>
          </div>
        </div>
        <ol>
          {LECTURES.map((l) => (
            <LectureRow key={l.slug} lecture={l} onOpen={onOpen} named={l.slug === lastSlug} run={run} />
          ))}
        </ol>
      </section>

      <section id="how" className="bg-sheet">
        <div className="wrap">
          <QA q="How was each sheet made?">
            <p>
              ffmpeg takes the audio out of the video and Whisper transcribes it in 10-minute pieces, with timestamps. Gemini reads the transcript in overlapping parts and writes cue questions, notes and quiz questions for each. The
              parts are joined into one sheet, and every cue keeps the time it was taught.
            </p>
          </QA>
          <QA q="Can I use my own lecture?">
            <p>Not on this page. The server is too small to run Whisper for visitors, and open uploads would use up my Gemini quota.</p>
            <p>
              The full app runs on your own computer, where it also takes YouTube links and answers questions about the lecture. <External href={REPO_URL}>Instructions are on GitHub</External>.
            </p>
          </QA>
          <QA q="Are the notes right?">
            <p>Check before you rely on them. Compared with MIT's own captions, Whisper got 7% of words wrong in 6.006 and 10% in 8.04, and Gemini can misread a point too. The time beside each cue plays that moment of the video.</p>
          </QA>
          <QA q="Whose lectures are these?">
            <p>
              They belong to their instructors and MIT OpenCourseWare, shared under CC BY-NC-SA 4.0. I changed them by transcribing them with Whisper and condensing them with Gemini. The notes are shared under the same licence, and
              neither MIT nor the instructors endorse them.
            </p>
          </QA>
        </div>
      </section>
    </>
  );
}

export default function DemoApp() {
  const [view, setView] = useState(() => ({ slug: slugFromHash(), cue: null }));
  const [lastSlug, setLastSlug] = useState(view.slug); // the row that shares its number, title and line with the open lecture
  const [quizOpen, setQuizOpen] = useState(false);
  const galleryScroll = useRef(0);
  const lecture = LECTURES.find((l) => l.slug === view.slug) || null;

  const show = (slug, cue = null) => {
    if (!lecture && slug) galleryScroll.current = window.scrollY;
    const change = () => {
      setQuizOpen(false);
      setView({ slug, cue });
    };
    if (slug) setLastSlug(slug);
    // Let the chosen row take its transition names before the browser photographs the page.
    requestAnimationFrame(() =>
      withTransition(() => {
        change();
        if (cue == null) requestAnimationFrame(() => window.scrollTo({ top: slug ? 0 : galleryScroll.current, behavior: "instant" }));
      })
    );
  };

  const open = (slug, cue) => {
    show(slug, cue);
    window.history.pushState(null, "", hrefFor(slug));
  };

  useEffect(() => {
    const onPop = () => show(slugFromHash());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [lecture]);

  useEffect(() => {
    document.title = lecture ? `${lecture.code} ${lecture.title}: Cornell notes` : "Lecture to Notes: three MIT lectures as Cornell notes";
  }, [lecture]);

  // NotesView expects an API job; the demo's "job" points at the official YouTube upload for playback.
  const job = lecture && {
    job_id: lecture.slug,
    youtube_id: lecture.youtube_id,
    source_url: lecture.ocw_url,
    code: lecture.code,
    heading: lecture.title,
    duration: lecture.data.transcript.duration,
    work: lecture.data.processing?.seconds,
    credit: (
      <p className="mt-4 max-w-[76ch] text-[15px] leading-normal text-ink-2">
        <Attribution lecture={lecture} /> Transcribed by Whisper and condensed by Gemini, so there may be mistakes. These notes carry the same licence and aren't endorsed by MIT or the instructor.
      </p>
    ),
  };

  const links = (
    <>
      <button
        onClick={() => {
          if (lecture) open(null);
          setTimeout(() => document.getElementById("how")?.scrollIntoView({ behavior: scrollBehavior() }), lecture ? 450 : 0);
        }}
        className="link min-h-10"
      >
        How it works
      </button>
      <a href={REPO_URL} target="_blank" rel="noreferrer" className="link inline-flex min-h-10 items-center">Source code</a>
    </>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <Nav onHome={() => (lecture ? open(null) : window.scrollTo({ top: 0 }))} user={null} links={links} />

      <main>
        {lecture ? (
          <NotesView
            key={lecture.slug}
            notes={lecture.data.notes}
            job={job}
            startAt={view.cue}
            named
            askable={false}
            onQuiz={() => setQuizOpen(true)}
            back={
              <a
                href={hrefFor(null)}
                onClick={(e) => {
                  if (!isPlainClick(e)) return;
                  e.preventDefault();
                  open(null);
                }}
                className="link inline-flex min-h-10 items-center whitespace-nowrap text-[15px] font-semibold"
              >
                All three lectures
              </a>
            }
          />
        ) : (
          <Gallery onOpen={open} lastSlug={lastSlug} />
        )}
      </main>

      <footer className="wrap flex flex-1 flex-col text-[15px] print:hidden">
        <div className="cornell flex-1">
          <div className="cue hidden md:block" />
          <p className="note py-8">
            Lectures from MIT OpenCourseWare, CC BY-NC-SA 4.0. <a href={REPO_URL} target="_blank" rel="noreferrer" className="link">Source code on GitHub</a>
          </p>
        </div>
      </footer>

      {quizOpen && lecture && <QuizModal mcqs={lecture.data.notes.mcqs} topic={lecture.title} onClose={() => setQuizOpen(false)} />}
    </div>
  );
}
