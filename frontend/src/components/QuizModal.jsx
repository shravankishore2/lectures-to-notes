import { useCallback, useEffect, useRef, useState } from "react";
import { TickMark, XIcon } from "./Icons.jsx";
import MathText from "./MathText.jsx";

const LETTERS = [..."ABCDEFGHI"]; // as many as there are number keys

// Models tend to put the right answer in the same slot; reshuffle options every round.
function shuffleOptions(q) {
  const options = [...q.options];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return { ...q, options };
}

/** One mark per question: tall for right, short and red for wrong, a stub for not yet. */
function Tally({ pool, pos, finished, result }) {
  return (
    <div className="flex h-7 items-end gap-[3px]" aria-hidden="true">
      {pool.map((i, k) => {
        const r = result(i);
        const look = r == null ? (k === pos && !finished ? "h-3 bg-ink" : "h-3 bg-ink/25") : r ? "h-7 bg-ink" : "h-3 bg-pen";
        return <span key={i} className={`max-w-4 flex-1 transition-[height] duration-200 ${look}`} />;
      })}
    </div>
  );
}

export default function QuizModal({ mcqs: source, topic, onClose }) {
  const [mcqs, setDeck] = useState(() => source.map(shuffleOptions));
  const [pool, setPool] = useState(() => source.map((_, i) => i)); // indices into mcqs for this round
  const [pos, setPos] = useState(0);
  const [picks, setPicks] = useState({}); // mcq index -> picked option index
  const [finished, setFinished] = useState(false);
  const dialog = useRef(null);
  const nextButton = useRef(null);
  const heading = useRef(null);

  const qi = pool[pos];
  const q = mcqs[qi];
  const picked = picks[qi];
  const answered = picked !== undefined;
  const correctIdx = q ? q.options.indexOf(q.answer) : -1;
  const result = (i) => (picks[i] === undefined ? null : mcqs[i].options[picks[i]] === mcqs[i].answer);
  const score = pool.filter((i) => result(i) === true).length;
  const missed = pool.filter((i) => result(i) === false);

  const choose = useCallback(
    (opt) => {
      if (answered || !q || opt >= q.options.length) return;
      setPicks((p) => ({ ...p, [qi]: opt }));
    },
    [answered, q, qi]
  );

  const next = useCallback(() => {
    if (!answered) return;
    if (pos + 1 >= pool.length) setFinished(true);
    else setPos((p) => p + 1);
  }, [answered, pos, pool.length]);

  const startRound = (indices) => {
    setDeck(source.map(shuffleOptions));
    setPool(indices);
    setPicks({});
    setPos(0);
    setFinished(false);
  };

  // A native dialog brings the focus trap, Esc and inert page with it.
  useEffect(() => {
    const el = dialog.current;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!el.open) el.showModal();
    heading.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      el.close();
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (finished || e.metaKey || e.ctrlKey || e.altKey) return;
      const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : LETTERS.indexOf(e.key.toUpperCase());
      if (n >= 0) choose(n);
      else if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose, next, finished]);

  // After answering, Enter moves on; after moving on, screen readers land on the new question.
  useEffect(() => {
    if (answered && !finished) nextButton.current?.focus({ preventScroll: true });
  }, [answered, finished]);
  useEffect(() => {
    if (!answered || finished) {
      heading.current?.focus({ preventScroll: true });
      dialog.current?.scrollTo({ top: 0 });
    }
  }, [pos, finished, pool]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <dialog
      ref={dialog}
      className="quiz print:hidden"
      aria-label={`Quiz: ${topic}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="wrap flex min-h-full flex-col">
        <div className="cornell">
          <p className="cue hidden self-end pb-4 font-semibold md:block">Quiz</p>
          <div className="note flex items-end justify-between gap-6 pb-4 pt-6">
            <div className="min-w-0 flex-1"><Tally pool={pool} pos={pos} finished={finished} result={result} /></div>
            <button onClick={onClose} className="btn btn-quiet min-h-10">Close</button>
          </div>
        </div>

        {finished ? (
          <>
            <div className="cornell">
              <p className="cue course-no pb-4 pt-6 md:pt-12">
                {score}<span className="text-ink/45">/{pool.length}</span>
              </p>
              <div className="note pb-10 md:pt-12">
                <h2 ref={heading} tabIndex={-1} className="font-text text-[2rem] font-semibold leading-tight outline-none">
                  {missed.length === 0 ? "All correct." : missed.length === 1 ? "One to look at again." : `${missed.length} to look at again.`}
                </h2>
                <div className="mt-6 flex flex-wrap gap-3">
                  {missed.length > 0 && <button onClick={() => startRound(missed)} className="btn">Retry {missed.length === 1 ? "that one" : `those ${missed.length}`}</button>}
                  <button onClick={() => startRound(source.map((_, i) => i))} className="btn btn-quiet">Start again</button>
                  <button onClick={onClose} className="btn btn-quiet">Back to the notes</button>
                </div>
              </div>
            </div>
            <div className="flex flex-1 flex-col pb-12">
              {missed.map((i) => (
                <div key={i} className="cornell border-t-[1.5px] border-ink/20">
                  <h3 className="cue pb-1 pt-6 font-text text-[1.15rem] font-bold leading-snug md:pb-6"><MathText>{mcqs[i].question}</MathText></h3>
                  <div className="note pb-6 pt-1 font-text text-[1.12rem] leading-snug md:pt-6">
                    <p><span className="sr-only">You answered: </span><span className="struck"><MathText>{mcqs[i].options[picks[i]]}</MathText></span></p>
                    <p className="mt-2 flex gap-3"><TickMark className="mt-1 h-4 w-4 shrink-0 text-ok" /><span><span className="sr-only">Correct answer: </span><MathText>{mcqs[i].answer}</MathText></span></p>
                  </div>
                </div>
              ))}
              <div className="cornell flex-1"><div className="cue hidden md:block" /><div className="note" /></div>
            </div>
          </>
        ) : (
          <div className="cornell flex-1">
            <p className="cue pb-3 pt-6 md:pt-12">
              <span className="course-no block">{pos + 1}</span>
              <span className="mt-4 block text-[15px] text-ink-2">of {pool.length}</span>
            </p>
            <div className="note pb-16 md:pt-11">
              <div key={qi} className="turn">
                <h2 ref={heading} tabIndex={-1} className="max-w-[32ch] text-balance font-text text-[1.7rem] font-semibold leading-[1.18] outline-none sm:text-[2.2rem]"><MathText>{q.question}</MathText></h2>
                <ul className="mt-8 max-w-[760px] border-t-[1.5px] border-ink">
                  {q.options.map((opt, i) => {
                    const right = answered && i === correctIdx;
                    const wrong = answered && i === picked && !right;
                    return (
                      <li key={i} className="border-b-[1.5px] border-ink">
                        <button
                          onClick={() => choose(i)}
                          disabled={answered}
                          className={`flex min-h-14 w-full items-start gap-4 px-3 py-3.5 text-left font-text text-[1.18rem] leading-snug transition-colors duration-150 ${
                            right ? "bg-sheet" : answered ? "" : "hover:bg-cover-2"
                          } ${answered && !right && !wrong ? "text-ink-2" : ""}`}
                        >
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center font-sans text-base font-bold">
                            {right ? <TickMark className="h-6 w-6 text-ok" /> : wrong ? <XIcon className="h-5 w-5 text-pen" /> : LETTERS[i]}
                          </span>
                          <span className="pt-0.5"><span className={wrong ? "struck" : ""}><MathText>{opt}</MathText></span></span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-6 flex min-h-12 flex-wrap items-center gap-x-5 gap-y-3">
                  {answered && (
                    <button ref={nextButton} onClick={next} className="btn">{pos + 1 >= pool.length ? "See your score" : "Next question"}</button>
                  )}
                  <p className="font-semibold" aria-live="polite">
                    {answered && (picked === correctIdx ? "Correct." : `The answer is ${LETTERS[correctIdx]}.`)}
                  </p>
                  {!answered && <p className="hidden text-[15px] text-ink-2 sm:block">You can also press 1 to {q.options.length}.</p>}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
