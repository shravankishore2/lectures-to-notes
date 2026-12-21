import { useEffect, useState } from "react";
import { errorMessage, login, signup, signupOpen } from "../lib/api";
import Tabs from "./Tabs.jsx";

export default function AuthCard({ onAuthed, notice }) {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [canSignUp, setCanSignUp] = useState(true);
  const signingIn = mode === "signin";

  useEffect(() => {
    signupOpen().then(setCanSignUp, () => {}); // server unreachable: submitting will say so
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onAuthed(await (signingIn ? login(email, password) : signup(email, password)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[460px] font-sans text-base">
      <Tabs
        tabs={[["signin", "Sign in"], ...(canSignUp ? [["signup", "Create an account"]] : [])]}
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
        }}
        label="Account"
      />
      <form onSubmit={submit} className="space-y-4 pt-5">
        {notice && !error && <p>{notice}</p>}
        <label className="block font-semibold">
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5 font-normal" />
        </label>
        <label className="block font-semibold">
          Password
          <input
            type="password"
            required
            minLength={signingIn ? undefined : 8}
            autoComplete={signingIn ? "current-password" : "new-password"}
            aria-describedby={signingIn ? undefined : "password-rule"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="field mt-1.5 font-normal"
          />
          {!signingIn && <span id="password-rule" className="mt-1.5 block text-[15px] font-normal text-ink-2">At least 8 characters.</span>}
        </label>
        {error && <p role="alert" className="arrive border-l-4 border-pen bg-sheet px-3 py-2">{error}</p>}
        <button type="submit" disabled={busy} className="btn">{busy ? "One moment" : signingIn ? "Sign in" : "Create account"}</button>
      </form>
    </div>
  );
}
