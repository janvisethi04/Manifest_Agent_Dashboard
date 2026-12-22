"use client";

import { useEffect, useState } from "react";

export default function BoardZoom({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = `/api/admin/board-image?${new URLSearchParams({ call_id: sessionId })}`;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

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
      <div className="modal-actions" style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "12px", alignItems: "center" }}>
        {!failed && loaded && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            style={{
              padding: "8px 16px", borderRadius: 8, border: "1px solid #d1d5db",
              background: "#ffffff", color: "#111827", fontSize: "0.875rem",
              fontWeight: 600, cursor: "pointer",
            }}
          >
            Zoom in
          </button>
        )}
        <a
          href={src}
          download={`vision-board-${sessionId}.png`}
          style={{
            padding: "8px 16px", borderRadius: 8, border: "1px solid #d1d5db",
            background: "#f9fafb", color: "#111827", fontSize: "0.875rem",
            fontWeight: 600, textDecoration: "none", display: "inline-block",
          }}
        >
          Download PNG
        </a>
      </div>
      {open && (
        <dialog
          open
          onClick={() => setOpen(false)}
          style={{
            position: "fixed", inset: 0, width: "100vw", height: "100vh",
            maxWidth: "100vw", maxHeight: "100vh", margin: 0, padding: "24px",
            boxSizing: "border-box", background: "rgba(10,5,15,0.92)",
            display: "flex", alignItems: "center", justifyContent: "center",
            border: "none", zIndex: 9999, cursor: "zoom-out",
          }}
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close zoom"
            style={{
              position: "fixed", top: "16px", right: "20px",
              padding: "8px 14px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.25)",
              background: "rgba(255,255,255,0.14)", color: "#ffffff",
              fontSize: "0.85rem", fontWeight: 600, cursor: "pointer", zIndex: 10000,
            }}
          >
            Close ✕
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element -- same proxied admin image, full size */}
          <img
            src={src}
            alt="Vision board, full size"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: "92vw", maxHeight: "88vh", width: "auto", height: "auto",
              objectFit: "contain", borderRadius: 12, boxShadow: "0 20px 60px rgba(0,0,0,0.6)",
              cursor: "default",
            }}
          />
        </dialog>
      )}
    </>
  );
}
