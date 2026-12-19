"use client";

import { useRef, useState, useTransition } from "react";
import {
  addAdminPractice,
  addAdminRecommendation,
  clearBoardOverride,
  overrideBoardAffirmation,
  overrideBoardPng,
} from "./admin-actions";

export default function AdminEditPanel({ sessionId }: { sessionId: string }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [affirmation, setAffirmation] = useState("");
  const [practiceTitle, setPracticeTitle] = useState("");
  const [practiceDuration, setPracticeDuration] = useState("5 min");
  const [recoTitle, setRecoTitle] = useState("");
  const [recoUrl, setRecoUrl] = useState("");
  const [recoWhy, setRecoWhy] = useState("");
  const [pngFile, setPngFile] = useState<File | null>(null);
  const pngInputRef = useRef<HTMLInputElement>(null);

  function run(label: string, action: () => Promise<void>, onSuccess?: () => void) {
    setMessage(null);
    startTransition(async () => {
      try {
        await action();
        onSuccess?.();
        setMessage(`${label} saved — the user's dashboard now reflects this.`);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Something went wrong.");
      }
    });
  }

  return (
    <section className="panel padded admin-edit">
      <h2>Admin edit (this session only)</h2>
      <p className="modal-sub">
        Changes appear on this user’s dashboard the next time they open it. No notification is sent.
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          run("Affirmation override", () =>
            overrideBoardAffirmation(sessionId, affirmation),
          );
        }}
      >
        <h3><label style={{ fontSize: "inherit" }} htmlFor="affirmationOverride">Override board affirmation</label></h3>
        <textarea
          id="affirmationOverride"
          className="field-textarea"
          rows={2}
          maxLength={400}
          value={affirmation}
          onChange={(event) => setAffirmation(event.currentTarget.value)}
          placeholder="Replacement affirmation text shown on the board…"
        />
        <div className="modal-actions">
          <button className="btn-call" type="submit" disabled={pending || !affirmation.trim()}>
            Save override
          </button>
          <button
            className="btn-ghost"
            type="button"
            disabled={pending}
            onClick={() => run("Clear override", () => clearBoardOverride(sessionId))}
          >
            Clear override
          </button>
        </div>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!pngFile) return;
          run(
            "Board image replacement",
            () => overrideBoardPng(sessionId, pngFile),
            () => {
              setPngFile(null);
              if (pngInputRef.current) pngInputRef.current.value = "";
            },
          );
        }}
      >
        <h3><label style={{ fontSize: "inherit" }} htmlFor="boardPngUpload">Replace board image (PNG)</label></h3>
        <input
          id="boardPngUpload"
          ref={pngInputRef}
          type="file"
          accept="image/png"
          onChange={(event) => setPngFile(event.currentTarget.files?.[0] || null)}
        />
        <div className="modal-actions">
          <button className="btn-call" type="submit" disabled={pending || !pngFile}>
            Upload replacement image
          </button>
        </div>
      </form>

      <form
        className="practice-fields"
        onSubmit={(event) => {
          event.preventDefault();
          run(
            "Daily practice item",
            () => addAdminPractice(sessionId, practiceTitle, practiceDuration),
            () => setPracticeTitle(""),
          );
        }}
      >
        <h3>Daily practice</h3>
        <label>
          Practice title
          <input
            id="adminPracticeTitle"
            className="field-textarea"
            value={practiceTitle}
            onChange={(event) => setPracticeTitle(event.currentTarget.value)}
            placeholder="Practice title"
            maxLength={140}
          />
        </label>
        <label>
          Duration
          <input
            className="field-textarea"
            value={practiceDuration}
            onChange={(event) => setPracticeDuration(event.currentTarget.value)}
            placeholder="Duration (e.g. 5 min)"
            maxLength={24}
          />
        </label>
        <div className="modal-actions">
          <button className="btn-call" type="submit" disabled={pending || !practiceTitle.trim()}>
            Add practice item
          </button>
        </div>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(
            "Recommendation",
            () => addAdminRecommendation(sessionId, recoTitle, recoUrl, recoWhy),
            () => {
              setRecoTitle("");
              setRecoUrl("");
              setRecoWhy("");
            },
          );
        }}
      >
        <h3>Recommendation</h3>
        <label>
          Title
          <input
            id="adminRecoTitle"
            className="field-textarea"
            value={recoTitle}
            onChange={(event) => setRecoTitle(event.currentTarget.value)}
            placeholder="Title"
            maxLength={140}
          />
        </label>
        <label>
          Link
          <input
            className="field-textarea"
            value={recoUrl}
            onChange={(event) => setRecoUrl(event.currentTarget.value)}
            placeholder="Link (https://…)"
            maxLength={2000}
          />
        </label>
        <label>
          Why it fits (optional)
          <input
            className="field-textarea"
            value={recoWhy}
            onChange={(event) => setRecoWhy(event.currentTarget.value)}
            placeholder="Why it fits (optional)"
            maxLength={240}
          />
        </label>
        <div className="modal-actions">
          <button
            className="btn-call"
            type="submit"
            disabled={pending || !recoTitle.trim() || !recoUrl.trim()}
          >
            Add recommendation
          </button>
        </div>
      </form>

      {message && <p role="status">{message}</p>}
    </section>
  );
}
