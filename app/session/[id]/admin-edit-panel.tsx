"use client";

import { useRef, useState, useTransition } from "react";
import {
  addAdminPractice,
  addAdminRecommendation,
  clearBoardOverride,
  overrideBoardAffirmation,
  overrideBoardPng,
} from "./admin-actions";

export default function AdminEditPanel({
  sessionId,
  profileId,
}: {
  sessionId: string;
  profileId: string;
}) {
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
    <section className="panel padded">
      <h2>Admin edit (this session only)</h2>
      <p className="modal-sub">
        Changes here are saved for this user and session and show up on their own dashboard
        the next time they load it — they are not notified.
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          run("Affirmation override", () =>
            overrideBoardAffirmation(sessionId, profileId, affirmation),
          );
        }}
      >
        <label htmlFor="affirmationOverride">Override board affirmation</label>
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
            onClick={() => run("Clear override", () => clearBoardOverride(sessionId, profileId))}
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
            () => overrideBoardPng(sessionId, profileId, pngFile),
            () => {
              setPngFile(null);
              if (pngInputRef.current) pngInputRef.current.value = "";
            },
          );
        }}
      >
        <label htmlFor="boardPngUpload">Replace board image (upload PNG)</label>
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
        onSubmit={(event) => {
          event.preventDefault();
          run(
            "Daily practice item",
            () => addAdminPractice(sessionId, profileId, practiceTitle, practiceDuration),
            () => setPracticeTitle(""),
          );
        }}
      >
        <label htmlFor="adminPracticeTitle">Add daily practice item</label>
        <input
          id="adminPracticeTitle"
          className="field-textarea"
          value={practiceTitle}
          onChange={(event) => setPracticeTitle(event.currentTarget.value)}
          placeholder="Practice title"
          maxLength={140}
        />
        <input
          className="field-textarea"
          value={practiceDuration}
          onChange={(event) => setPracticeDuration(event.currentTarget.value)}
          placeholder="Duration (e.g. 5 min)"
          maxLength={24}
        />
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
            () => addAdminRecommendation(sessionId, profileId, recoTitle, recoUrl, recoWhy),
            () => {
              setRecoTitle("");
              setRecoUrl("");
              setRecoWhy("");
            },
          );
        }}
      >
        <label htmlFor="adminRecoTitle">Add recommendation</label>
        <input
          id="adminRecoTitle"
          className="field-textarea"
          value={recoTitle}
          onChange={(event) => setRecoTitle(event.currentTarget.value)}
          placeholder="Title"
          maxLength={140}
        />
        <input
          className="field-textarea"
          value={recoUrl}
          onChange={(event) => setRecoUrl(event.currentTarget.value)}
          placeholder="Link (https://…)"
          maxLength={2000}
        />
        <input
          className="field-textarea"
          value={recoWhy}
          onChange={(event) => setRecoWhy(event.currentTarget.value)}
          placeholder="Why it fits (optional)"
          maxLength={240}
        />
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
