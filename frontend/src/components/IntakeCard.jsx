import { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { formatSize, sourceLabel } from "../lib/format";
import Tabs from "./Tabs.jsx";

const ACCEPT = {
  "audio/*": [".mp3", ".wav", ".m4a", ".ogg", ".flac", ".opus", ".aac"],
  "video/*": [".mp4", ".webm", ".mkv", ".mov"],
};

export default function IntakeCard({ onSubmitFile, onSubmitUrl, busy, uploadProgress }) {
  const [mode, setMode] = useState("file");
  const [focusUrl, setFocusUrl] = useState(false);
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [reject, setReject] = useState(null);

  const onDrop = useCallback((accepted, rejected) => {
    setReject(rejected.length ? "That file type isn't supported. Try MP3, MP4, WAV, M4A, WEBM or MOV." : null);
    if (accepted[0]) setFile(accepted[0]);
  }, []);
  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, accept: ACCEPT, multiple: false, disabled: busy });

  const source = sourceLabel(url.trim());
  const uploading = busy && mode === "file";

  return (
    <div className="max-w-[640px] font-sans text-base leading-normal">
      <Tabs
        tabs={[["file", "Upload a recording"], ["link", "Paste a link"]]}
        value={mode}
        onChange={(m, byKeys) => {
          setMode(m);
          setFocusUrl(!byKeys);
        }}
        label="Where the lecture comes from"
      />

      {mode === "file" ? (
        <div className="pt-5">
          {!file ? (
            <div
              {...getRootProps()}
              className={`flex min-h-44 cursor-pointer flex-col justify-end border-[1.5px] border-ink p-5 transition-colors duration-150 ${isDragActive ? "bg-ink text-white" : "bg-sheet hover:bg-cover-2"}`}
            >
              <input {...getInputProps()} aria-label="Choose a recording" />
              <p className="text-[1.3rem] font-semibold">{isDragActive ? "Drop it" : "Drop a recording here, or choose a file"}</p>
              <p className={`mt-1 text-[15px] ${isDragActive ? "" : "text-ink-2"}`}>MP3, MP4, WAV, M4A, WEBM or MOV, up to 500 MB</p>
            </div>
          ) : (
            <div className="border-[1.5px] border-ink bg-sheet">
              <div className="flex items-baseline gap-4 p-5">
                <p className="min-w-0 flex-1 truncate text-[1.15rem] font-semibold">{file.name}</p>
                <p className="shrink-0 text-[15px] tabular-nums text-ink-2">{formatSize(file.size)}</p>
                {!busy && <button onClick={() => setFile(null)} className="link shrink-0 text-[15px]">Remove</button>}
              </div>
              {/* The button becomes the progress bar, so there's one place to look. */}
              <button onClick={() => onSubmitFile(file)} disabled={busy} className="btn relative w-full overflow-hidden disabled:opacity-100">
                {uploading && <span className="absolute inset-0 origin-left bg-[#3d5689] transition-transform duration-200" style={{ transform: `scaleX(${uploadProgress / 100})` }} />}
                <span className="relative tabular-nums">{uploading ? (uploadProgress < 100 ? `Uploading, ${uploadProgress}%` : "Saving") : "Make notes"}</span>
              </button>
            </div>
          )}
          {reject && <p role="alert" className="arrive mt-3 border-l-4 border-pen bg-sheet px-3 py-2">{reject}</p>}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onSubmitUrl(url.trim());
          }}
          className="pt-5"
        >
          <label className="block font-semibold" htmlFor="lecture-url">Link to the lecture</label>
          <div className="mt-1.5 flex">
            <input id="lecture-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=" disabled={busy} autoFocus={focusUrl} className="field min-w-0 flex-1 border-r-0" />
            <button type="submit" disabled={busy || !url.trim()} className="btn">{busy ? "Adding" : "Make notes"}</button>
          </div>
          <p className="mt-2 text-[15px] text-ink-2" aria-live="polite">
            {source ? `${source}. Only the audio will be downloaded.` : "YouTube, Vimeo, most lecture sites, or a direct link to an audio or video file."}
          </p>
        </form>
      )}
    </div>
  );
}
