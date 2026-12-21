import { scrollBehavior } from "../lib/motion";

/** The sheet's heading row: name in the cue column, links starting at the line. On phones the links drop below the name if they don't fit beside it. */
export default function Nav({ onHome, showNew, user, onSignOut, links = null }) {
  const go = (id) => {
    onHome();
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: scrollBehavior() }), 30);
  };

  return (
    <header className="wrap print:hidden">
      <nav className="cornell max-md:flex max-md:flex-wrap max-md:justify-between max-md:gap-x-4 max-md:py-4" aria-label="Main">
        <div className="cue flex items-center md:py-4">
          <button onClick={onHome} className="min-h-10 whitespace-nowrap text-left text-[1.12rem] font-bold tracking-[-0.01em] hover:underline hover:underline-offset-4">
            Lecture to Notes
          </button>
        </div>
        <div className="note flex items-center gap-5 text-[15px] font-semibold md:gap-7 md:py-4">
          {links}
          {!links && !user && <button onClick={() => go("how")} className="link min-h-10">How it works</button>}
          {user && <button onClick={() => go("library")} className="link min-h-10">Library</button>}
          {showNew && <button onClick={onHome} className="link min-h-10 whitespace-nowrap" aria-label="New lecture"><span className="max-sm:hidden">New lecture</span><span className="sm:hidden">New</span></button>}
          {user && (
            <span className="flex min-w-0 items-center gap-5 md:ml-auto">
              <span className="hidden truncate font-normal text-ink-2 md:block">{user.email}</span>
              <button onClick={onSignOut} className="link min-h-10 whitespace-nowrap">Sign out</button>
            </span>
          )}
        </div>
      </nav>
    </header>
  );
}
