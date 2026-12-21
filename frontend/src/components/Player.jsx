import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { errorMessage, mediaUrl } from "../lib/api";
import { afterTransition, scrollBehavior } from "../lib/motion";

const YT_ORIGIN = "https://www.youtube-nocookie.com";

/**
 * YouTube lectures play in an embed (driven through the iframe postMessage API, no extra script);
 * uploads and other links play the compact audio copy the backend keeps. Exposes `seek(seconds)` and
 * reports progress through `onTime(seconds, duration)`.
 */
const Player = forwardRef(function Player({ job, onTime }, ref) {
  const frame = useRef(null);
  const audio = useRef(null);
  const report = useRef(onTime);
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);
  const [settled, setSettled] = useState(false);
  const yt = job.youtube_id;
  report.current = onTime;

  useEffect(() => {
    setSrc(null);
    setError(null);
    if (!yt && job.has_audio) mediaUrl(job.job_id).then(setSrc).catch((e) => setError(errorMessage(e)));
  }, [job.job_id, job.has_audio, yt]);

  // Putting an embed on the page during a view transition can freeze the whole page for 4 s (Chromium), so it waits its turn.
  useEffect(() => {
    let here = true;
    afterTransition().then(() => here && setSettled(true));
    return () => (here = false);
  }, []);

  const post = (message) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), YT_ORIGIN);
  const command = (func, args = []) => post({ event: "command", func, args });

  // Once told we're "listening", the embed sends its current time about four times a second while playing.
  useEffect(() => {
    if (!yt) return;
    const onMessage = (e) => {
      if (e.origin !== YT_ORIGIN || e.source !== frame.current?.contentWindow || typeof e.data !== "string") return;
      try {
        const { info } = JSON.parse(e.data);
        const t = info?.currentTime ?? info?.progressState?.current;
        if (typeof t === "number" && t > 0) report.current?.(t, info.duration ?? info.progressState?.duration);
      } catch {
        /* not one of ours */
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [yt]);

  useImperativeHandle(
    ref,
    () => ({
      seek(t) {
        if (yt) {
          command("seekTo", [t, true]);
          command("playVideo");
          const box = frame.current?.getBoundingClientRect();
          if (box && (box.bottom < 80 || box.top > window.innerHeight)) frame.current.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
        } else if (audio.current) {
          audio.current.currentTime = t;
          audio.current.play().catch(() => {});
        }
      },
    }),
    [yt]
  );

  if (yt && !settled) return <div className="aspect-video w-full bg-ink" />;
  if (yt) {
    const origin = encodeURIComponent(window.location.origin);
    return (
      <iframe
        ref={frame}
        title="Lecture video"
        className="block aspect-video w-full bg-ink"
        src={`${YT_ORIGIN}/embed/${yt}?enablejsapi=1&rel=0&playsinline=1&origin=${origin}`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        onLoad={() => post({ event: "listening" })}
      />
    );
  }

  if (!job.has_audio) return null;
  if (error) return <p className="text-sm text-pen">{error}</p>;
  return (
    <audio
      ref={audio}
      src={src || undefined}
      controls
      preload="metadata"
      aria-label="Lecture recording"
      className="h-11 w-full"
      onTimeUpdate={(e) => e.target.currentTime > 0 && onTime?.(e.target.currentTime, e.target.duration)}
    />
  );
});

export default Player;
