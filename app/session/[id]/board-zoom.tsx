"use client";

import { useState } from "react";

export default function BoardZoom({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = `/api/admin/board-image?${new URLSearchParams({ call_id: sessionId })}`;

  return (
    <>
      <p className="modal-sub">
        {failed
          ? "Vision Board PNG missing / failed to load."
          : loaded
            ? "Vision Board PNG loaded."
            : "Loading the Vision Board PNG…"}
      </p>
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element -- proxied, non-static admin-only image
        <img
          src={src}
          alt="Vision board"
          className="board-inline-image"
          style={{ maxWidth: "100%", borderRadius: 12, cursor: "zoom-in" }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          onClick={() => setOpen(true)}
        />
      )}
      <div className="modal-actions">
        {!failed && loaded && (
          <button className="btn-call" type="button" onClick={() => setOpen(true)}>
            Zoom in
          </button>
        )}
        <a className="btn-ghost" href={src} download={`vision-board-${sessionId}.png`}>
          Download PNG
        </a>
      </div>
      {open && (
        <dialog
          open
          onClick={() => setOpen(false)}
          style={{
            position: "fixed", inset: 0, width: "100vw", height: "100vh", maxWidth: "100vw",
            maxHeight: "100vh", margin: 0, padding: "2rem", background: "rgba(10,5,15,0.92)",
            display: "grid", placeItems: "center", border: "none", zIndex: 999,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- same proxied admin image, full size */}
          <img src={src} alt="Vision board, full size" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 12 }} />
        </dialog>
      )}
    </>
  );
}
