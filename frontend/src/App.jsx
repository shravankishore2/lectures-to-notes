import { useCallback, useEffect, useRef, useState } from "react";
import Landing from "./components/Landing.jsx";
import Library from "./components/Library.jsx";
import Nav from "./components/Nav.jsx";
import NotesView from "./components/NotesView.jsx";
import ProcessingView from "./components/ProcessingView.jsx";
import QuizModal from "./components/QuizModal.jsx";
import {
  cancelJob,
  deleteJob,
  errorMessage,
  getNotes,
  getStatus,
  hasToken,
  listJobs,
  me,
  retryJob,
  setToken,
  setUnauthorizedHandler,
  submitUrl,
  uploadFile,
} from "./lib/api";

const POLL_MS = 3000;
const TERMINAL = new Set(["done", "error", "cancelled"]);

const jobFromHash = () => new URLSearchParams(window.location.hash.slice(1)).get("job");
const setHash = (jobId) => window.history.replaceState(null, "", jobId ? `#job=${jobId}` : window.location.pathname);

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(!hasToken());
  const [authNotice, setAuthNotice] = useState(null);
  const [job, setJob] = useState(null); // {job_id, filename, source_url, status, stage, error, created_at}
  const [notes, setNotes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [banner, setBanner] = useState(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const pollRef = useRef(null);
  const opened = useRef(null); // id of the lecture on screen, or on its way there: a late reply about any other is dropped
  const deleted = useRef(new Set()); // job ids, so a list fetched before a delete finished can't bring its row back

  const refreshHistory = useCallback(
    () => (hasToken() ? listJobs().then((jobs) => setHistory(jobs.filter((j) => !deleted.current.has(j.job_id)))).catch(() => {}) : Promise.resolve()),
    []
  );

  const reset = useCallback(() => {
    clearInterval(pollRef.current);
    opened.current = null;
    setJob(null);
    setNotes(null);
    setQuizOpen(false);
    setBanner(null);
    setHash(null);
    window.scrollTo({ top: 0 });
  }, []);

  const openJob = useCallback(async (jobId) => {
    clearInterval(pollRef.current);
    opened.current = jobId;
    setNotes(null);
    setQuizOpen(false);
    setBanner(null);
    try {
      const status = await getStatus(jobId);
      if (opened.current !== jobId) return;
      setJob(status);
      setHash(jobId);
      if (status.status === "done") {
        const ready = await getNotes(jobId);
        if (opened.current !== jobId) return;
        setNotes(ready);
      }
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (opened.current !== jobId) return;
      opened.current = null;
      setBanner(errorMessage(e));
      setJob(null);
      setHash(null);
    }
  }, []);

  // Poll while a job is in flight.
  useEffect(() => {
    if (!job || TERMINAL.has(job.status)) return;
    pollRef.current = setInterval(async () => {
      try {
        const status = await getStatus(job.job_id);
        const ready = status.status === "done" ? await getNotes(job.job_id) : null; // before setJob, which ends the polling: if this fails, the next poll tries again
        if (opened.current !== job.job_id) return;
        if (status.status !== job.status || status.filename !== job.filename) refreshHistory();
        setJob(status);
        if (ready) {
          setNotes(ready);
          setBanner(null);
          refreshHistory();
        } else if (TERMINAL.has(status.status)) {
          refreshHistory();
        }
      } catch (e) {
        if (opened.current === job.job_id) setBanner(errorMessage(e));
      }
    }, POLL_MS);
    return () => clearInterval(pollRef.current);
  }, [job?.job_id, job?.status, job?.filename, refreshHistory]);

  const signOut = useCallback(
    (notice = null) => {
      setToken(null);
      setUser(null);
      setHistory([]);
      setAuthNotice(notice);
      reset();
    },
    [reset]
  );

  // Restore the session, and drop back to the sign-in card whenever the API says the token is no good.
  useEffect(() => {
    setUnauthorizedHandler((msg) => signOut(msg));
    if (!hasToken()) return;
    me()
      .then(setUser)
      .catch(() => {})
      .finally(() => setAuthReady(true));
  }, [signOut]);

  const onAuthed = ({ token, user: u }) => {
    setToken(token);
    setUser(u);
    setAuthNotice(null);
  };

  // Once signed in: load the library and resume from #job=<id>.
  useEffect(() => {
    if (!user) return;
    refreshHistory();
    const id = jobFromHash();
    if (id) openJob(id);
    const onHash = () => {
      const next = jobFromHash();
      if (next) openJob(next);
      refreshHistory();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [user, openJob, refreshHistory]);

  const startJob = async (promise) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await promise;
      opened.current = res.job_id;
      setJob({ ...res, stage: null, error: null });
      setHash(res.job_id);
      refreshHistory();
      window.scrollTo({ top: 0 });
    } catch (e) {
      setBanner(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitFile = (file) => {
    setUploadProgress(0);
    startJob(uploadFile(file, setUploadProgress));
  };
  const handleSubmitUrl = (url) => startJob(submitUrl(url));

  const handleCancel = async (j) => {
    try {
      const status = await cancelJob(j.job_id);
      if (opened.current === j.job_id) setJob(status);
      refreshHistory();
    } catch (e) {
      setBanner(errorMessage(e));
    }
  };

  const handleRetry = async (j) => {
    setBanner(null);
    try {
      const status = await retryJob(j.job_id);
      if (opened.current === j.job_id) setJob(status);
      refreshHistory();
    } catch (e) {
      setBanner(errorMessage(e));
    }
  };

  const handleDelete = async (j) => {
    try {
      await deleteJob(j.job_id);
      deleted.current.add(j.job_id);
      setHistory((jobs) => jobs.filter((x) => x.job_id !== j.job_id)); // now, not after the refresh, which can be slow or fail
      if (opened.current === j.job_id) reset();
      refreshHistory();
    } catch (e) {
      setBanner(errorMessage(e));
    }
  };

  const showNotes = job?.status === "done" && notes;

  return (
    <div className="flex min-h-dvh flex-col">
      <Nav onHome={reset} showNew={!!job} user={user} onSignOut={() => signOut()} />

      {banner && (
        <div className="fixed inset-x-0 bottom-0 z-50 bg-ink text-white print:hidden" role="alert">
          <div className="wrap arrive flex items-baseline justify-between gap-6 py-4">
            <p>{banner}</p>
            <button onClick={() => setBanner(null)} className="link shrink-0 font-semibold">Dismiss</button>
          </div>
        </div>
      )}

      <main>
        {!authReady && <div className="min-h-[70vh]" role="status" aria-label="Loading" />}

        {authReady && !job && (
          <Landing
            user={user}
            onAuthed={onAuthed}
            authNotice={authNotice}
            onSubmitFile={handleSubmitFile}
            onSubmitUrl={handleSubmitUrl}
            busy={busy}
            uploadProgress={uploadProgress}
          >
            {user && <Library jobs={history} activeId={null} onOpen={(j) => openJob(j.job_id)} onDelete={handleDelete} />}
          </Landing>
        )}

        {job && !showNotes && (
          <>
            <ProcessingView job={job} onReset={reset} onCancel={handleCancel} onRetry={handleRetry} />
            <Library jobs={history} activeId={job.job_id} onOpen={(j) => openJob(j.job_id)} onDelete={handleDelete} />
          </>
        )}

        {showNotes && <NotesView notes={notes} job={job} onQuiz={() => setQuizOpen(true)} onError={setBanner} />}
      </main>

      <footer className="wrap flex flex-1 flex-col text-[15px] print:hidden">
        <div className="cornell flex-1">
          <div className="cue hidden md:block" />
          <p className="note py-8">
            Transcribed by Whisper, written by Gemini. <a href="https://github.com/shravankishore2/lectures-to-notes" target="_blank" rel="noreferrer" className="link">Source code</a>
          </p>
        </div>
      </footer>

      {quizOpen && notes && <QuizModal mcqs={notes.mcqs} topic={notes.topic} onClose={() => setQuizOpen(false)} />}
    </div>
  );
}
