import { useEffect, useRef, useState } from "react";
import { ask, errorMessage } from "../lib/api";
import { formatClock } from "../lib/format";
import { scrollBehavior } from "../lib/motion";
import { PlayMark } from "./Icons.jsx";

let lastId = 0; // counted across lectures, so a late reply can't match a question asked about another one

/**
 * Same sheet as the notes: your question on the left of the line, the answer on the right.
 * `chat` is a list of {id, question, answer}; an exchange without an answer is still being looked up, even if this tab was closed meanwhile.
 */
export default function AskPanel({ jobId, notes, chat, setChat, canSeek, onSeek }) {
  const [input, setInput] = useState("");
  const endRef = useRef(null);
  const busy = chat.some((x) => !x.answer);

  useEffect(() => {
    if (chat.length) endRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
  }, [chat.length, busy]);

  const firstCue = notes.cornell_notes[0]?.cue.replace(/\?$/, "");
  const suggestions = ["Which ideas are most likely to be examined?", firstCue && `Explain this more simply: ${firstCue}`].filter(Boolean);

  const send = async (text) => {
    const question = text.trim();
    if (!question || busy) return;
    // The API takes at most 20 turns of 4,000 characters. Failed questions are left out: their "answer" is only an error message.
    const history = chat
      .filter((x) => !x.answer.error)
      .slice(-10)
      .flatMap((x) => [{ role: "user", content: x.question }, { role: "assistant", content: x.answer.content.slice(0, 4000) }]);
    const id = ++lastId;
    const reply = (answer) => setChat((c) => c.map((x) => (x.id === id ? { ...x, answer } : x)));
    setChat((c) => [...c, { id, question }]);
    setInput("");
    try {
      const res = await ask(jobId, question, history);
      reply({ content: res.answer, timestamps: res.timestamps });
    } catch (e) {
      reply({ content: errorMessage(e), error: true });
    }
  };

  return (
    <div className="pb-16 md:pb-0">
      {chat.map(({ id, question, answer }) => (
        <div key={id} className="cornell arrive">
          <h3 className="cue pb-1 pt-7 font-text text-[1.22rem] font-bold leading-[1.28] md:pb-7">{question}</h3>
          <div className="note pb-7 pt-1 md:pt-7" aria-live="polite">
            {answer ? (
              <>
                <p className={`arrive max-w-[62ch] whitespace-pre-line font-text text-[1.16rem] leading-[1.6] ${answer.error ? "text-pen" : ""}`}>{answer.content}</p>
                {answer.timestamps?.length > 0 && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-5 text-[15px] font-semibold tabular-nums">
                    {answer.timestamps.map((t) =>
                      canSeek ? (
                        <button key={t} onClick={() => onSeek(t)} aria-label={`Play from ${formatClock(t)}`} className="inline-flex min-h-8 items-center gap-2 hover:underline hover:underline-offset-4">
                          <PlayMark className="h-2.5" /> {formatClock(t)}
                        </button>
                      ) : (
                        <span key={t}>{formatClock(t)}</span>
                      )
                    )}
                  </p>
                )}
              </>
            ) : (
              <div className="mt-2 h-1.5 max-w-60 overflow-hidden bg-line" role="status" aria-label="Looking through the transcript">
                <div className="travel h-full bg-ink" />
              </div>
            )}
          </div>
        </div>
      ))}

      <div className="cornell">
        <div className="cue pt-7 text-[15px] leading-snug text-ink-2">Answers use only what was said in this lecture.</div>
        <div className="note pb-12 pt-4 md:pt-7">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex max-w-[640px]"
          >
            <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} placeholder="Ask about this lecture" aria-label="Your question" className="field min-w-0 flex-1 border-r-0" />
            <button type="submit" disabled={busy || !input.trim()} className="btn">Ask</button>
          </form>
          {!chat.length && (
            <ul className="mt-4 space-y-1">
              {suggestions.map((s) => (
                <li key={s}>
                  <button onClick={() => send(s)} className="link min-h-8 text-left">{s}</button>
                </li>
              ))}
            </ul>
          )}
          <div ref={endRef} />
        </div>
      </div>
    </div>
  );
}
