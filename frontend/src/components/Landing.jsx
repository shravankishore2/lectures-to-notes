import AuthCard from "./AuthCard.jsx";
import IntakeCard from "./IntakeCard.jsx";
import QA from "./QA.jsx";

export default function Landing({ user, onAuthed, authNotice, onSubmitFile, onSubmitUrl, busy, uploadProgress, children }) {
  return (
    <>
      <section className="wrap">
        <div className="cornell">
          <div className="cue hidden md:block" />
          <div className="note pb-4 pt-8 md:pt-14">
            <h1 className="max-w-[17ch] text-balance font-text text-[2.6rem] font-semibold leading-[1.03] tracking-[-0.015em] sm:text-[4rem]">Cornell notes from a lecture recording</h1>
          </div>
        </div>
        {user ? (
          <QA q="Which lecture?">
            <IntakeCard onSubmitFile={onSubmitFile} onSubmitUrl={onSubmitUrl} busy={busy} uploadProgress={uploadProgress} />
          </QA>
        ) : (
          <QA q="Do you have an account?">
            <AuthCard onAuthed={onAuthed} notice={authNotice} />
          </QA>
        )}
      </section>

      {children}

      <section className="bg-sheet">
        <div className="wrap md:py-0">
          <QA id="how" q="What do I get?">
            <p>A sheet laid out like this page, with questions on the left, answers on the right and a summary at the bottom. Each question links to the moment it was taught.</p>
            <p>There is also a quiz, a transcript you can search, and a box for asking about anything in the lecture. You can save the notes as a PDF, Markdown or Anki cards.</p>
          </QA>
          <QA q="How does it work?">
            <p>Whisper transcribes the recording on the server. Gemini reads the transcript in overlapping parts and writes the questions, notes and quiz, which are joined back together in order.</p>
          </QA>
          <QA q="How long does it take?">
            <p>A few minutes for a full lecture. A 76-minute one took 2 minutes 40 seconds on an M4 laptop. You can close the tab and come back.</p>
          </QA>
          <QA q="What happens to my recording?">
            <p>The original is deleted as soon as its audio has been extracted. A small audio copy is kept with your notes for playback, and only your account can open it. Deleting the lecture deletes everything.</p>
          </QA>
        </div>
      </section>
    </>
  );
}
