"use client";

import { useRef, useState, useTransition } from "react";
import {
  addAdminPractice,
  addAdminRecommendation,
  clearBoardOverride,
  deleteAdminPractice,
  deleteAdminRecommendation,
  overrideBoardAffirmation,
  overrideBoardContent,
  overrideBoardPng,
  type AdminDashboardSnapshot,
} from "./admin-actions";

export default function AdminEditPanel({
  sessionId,
  snapshot,
}: {
  sessionId: string;
  snapshot: AdminDashboardSnapshot | null;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [affirmation, setAffirmation] = useState(snapshot?.board_data.affirmation || "");
  const [practiceTitle, setPracticeTitle] = useState("");
  const [practiceDuration, setPracticeDuration] = useState("5 min");
  const [recoTitle, setRecoTitle] = useState("");
  const [recoUrl, setRecoUrl] = useState("");
  const [recoWhy, setRecoWhy] = useState("");
  const [pngFile, setPngFile] = useState<File | null>(null);
  const pngInputRef = useRef<HTMLInputElement>(null);
  const editorial = snapshot?.board_data.editorial || {};
  const [characterName, setCharacterName] = useState(snapshot?.board_data.character_name || "");
  const [movieScene, setMovieScene] = useState(snapshot?.board_data.movie_scene || "");
  const [groundingStory, setGroundingStory] = useState(snapshot?.board_data.grounding_story || "");
  const [mantra, setMantra] = useState(editorial.mantra || "");
  const [ritual, setRitual] = useState(editorial.ritual || "");
  const [gift, setGift] = useState(editorial.gift || "");
  const [iamLines, setIamLines] = useState<string[]>(
    editorial.iam_lines?.length ? editorial.iam_lines : [""],
  );
  const [lettingGo, setLettingGo] = useState<string[]>(
    editorial.letting_go?.length ? editorial.letting_go : [""],
  );
  const [dynamicSections, setDynamicSections] = useState<{ heading: string; content: string }[]>(
    snapshot?.board_data.dynamic_sections?.length
      ? snapshot.board_data.dynamic_sections
      : [{ heading: "", content: "" }],
  );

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

  if (!snapshot) {
    return (
      <section className="panel padded">
        <h2>Admin edit (this session only)</h2>
        <p className="modal-sub">
          Could not load this user&apos;s current board/practice/recommendation state — the
          Admin API may not be configured. Edits are disabled until this loads.
        </p>
      </section>
    );
  }

  const practiceItems = snapshot.daily_practice;
  const recoItems = snapshot.board_data.recommendations || [];

  return (
    <section className="panel padded">
      <h2>Admin edit (this session only)</h2>
      <p className="modal-sub">
        Changes here are saved for this user and session and show up on their own dashboard
        the next time they load it — they are not notified.
      </p>

      {/* EDIT / REPLACE — these two change something that already exists on the board. */}
      <div className="admin-edit-group">
        <h3>Edit the board affirmation text</h3>
        <p className="modal-sub">
          {snapshot.has_affirmation_override
            ? "Currently showing an admin-written override (below). Save to change it again, or clear it to fall back to the original."
            : "Currently showing the original Hero-written affirmation. Saving here replaces it with your text."}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run("Affirmation override", () =>
              overrideBoardAffirmation(sessionId, affirmation),
            );
          }}
        >
          <label htmlFor="affirmationOverride">New affirmation text</label>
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
              Save (replaces current affirmation)
            </button>
            {snapshot.has_affirmation_override && (
              <button
                className="btn-ghost"
                type="button"
                disabled={pending}
                onClick={() =>
                  run("Clear override", () => clearBoardOverride(sessionId), () => setAffirmation(""))
                }
              >
                Clear override (restore original)
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="admin-edit-group">
        <h3>Replace the board image</h3>
        <p className="modal-sub">
          {snapshot.has_image_override
            ? "Currently showing an admin-uploaded image. Uploading a new PNG replaces it again."
            : "Currently showing the auto-generated board image. Uploading a PNG replaces it entirely."}
        </p>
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
          <label htmlFor="boardPngUpload">Upload PNG to replace current image</label>
          <input
            id="boardPngUpload"
            ref={pngInputRef}
            type="file"
            accept="image/png"
            onChange={(event) => setPngFile(event.currentTarget.files?.[0] || null)}
          />
          <div className="modal-actions">
            <button className="btn-call" type="submit" disabled={pending || !pngFile}>
              Upload (replaces current image)
            </button>
          </div>
        </form>
      </div>

      {/* EDIT — every other piece of board text besides the affirmation. Saved together as one
          "board_data" override, same mechanism as the affirmation above. */}
      <div className="admin-edit-group">
        <h3>Edit vision board content</h3>
        <p className="modal-sub">
          Fields below are pre-filled with what&apos;s currently on this user&apos;s board. Change
          what you need and hit Save once — it replaces all of these on the board together.
          Leave a field as-is to keep its current value.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run("Vision board content", () =>
              overrideBoardContent(sessionId, {
                characterName,
                movieScene,
                groundingStory,
                mantra,
                ritual,
                gift,
                iamLines,
                lettingGo,
                dynamicSections,
              }),
            );
          }}
        >
          <label htmlFor="adminCharacterName">Character name (who they&apos;re becoming)</label>
          <input
            id="adminCharacterName"
            className="field-textarea"
            value={characterName}
            onChange={(event) => setCharacterName(event.currentTarget.value)}
            placeholder="e.g. The Grounded Builder"
            maxLength={120}
          />

          <label htmlFor="adminMovieScene">Vision scene (shown as the "My Vision" card)</label>
          <textarea
            id="adminMovieScene"
            className="field-textarea"
            rows={2}
            maxLength={600}
            value={movieScene}
            onChange={(event) => setMovieScene(event.currentTarget.value)}
          />

          <label htmlFor="adminGroundingStory">Grounding story</label>
          <textarea
            id="adminGroundingStory"
            className="field-textarea"
            rows={2}
            maxLength={600}
            value={groundingStory}
            onChange={(event) => setGroundingStory(event.currentTarget.value)}
          />

          <label htmlFor="adminMantra">Mantra (short, 3-6 words)</label>
          <input
            id="adminMantra"
            className="field-textarea"
            value={mantra}
            onChange={(event) => setMantra(event.currentTarget.value)}
            maxLength={80}
          />

          <label htmlFor="adminRitual">Daily ritual</label>
          <input
            id="adminRitual"
            className="field-textarea"
            value={ritual}
            onChange={(event) => setRitual(event.currentTarget.value)}
            maxLength={200}
          />

          <label htmlFor="adminGift">Gift (what the past year gave them)</label>
          <input
            id="adminGift"
            className="field-textarea"
            value={gift}
            onChange={(event) => setGift(event.currentTarget.value)}
            maxLength={200}
          />

          <label>I AM lines (up to 6)</label>
          {iamLines.map((line, index) => (
            <div className="list-row" key={index}>
              <input
                className="field-textarea"
                value={line}
                onChange={(event) => {
                  const next = [...iamLines];
                  next[index] = event.currentTarget.value;
                  setIamLines(next);
                }}
                maxLength={140}
                placeholder={`I AM line ${index + 1}`}
              />
              <button
                className="btn-ghost small"
                type="button"
                onClick={() => setIamLines(iamLines.filter((_, i) => i !== index))}
              >
                Remove
              </button>
            </div>
          ))}
          {iamLines.length < 6 && (
            <button
              className="btn-ghost small"
              type="button"
              onClick={() => setIamLines([...iamLines, ""])}
            >
              Add another I AM line
            </button>
          )}

          <label>Letting go (up to 5 short phrases)</label>
          {lettingGo.map((item, index) => (
            <div className="list-row" key={index}>
              <input
                className="field-textarea"
                value={item}
                onChange={(event) => {
                  const next = [...lettingGo];
                  next[index] = event.currentTarget.value;
                  setLettingGo(next);
                }}
                maxLength={40}
                placeholder={`Phrase ${index + 1}`}
              />
              <button
                className="btn-ghost small"
                type="button"
                onClick={() => setLettingGo(lettingGo.filter((_, i) => i !== index))}
              >
                Remove
              </button>
            </div>
          ))}
          {lettingGo.length < 5 && (
            <button
              className="btn-ghost small"
              type="button"
              onClick={() => setLettingGo([...lettingGo, ""])}
            >
              Add another phrase
            </button>
          )}

          <label>Board cards (heading + content, shown in the sticky-note ring)</label>
          {dynamicSections.map((section, index) => (
            <div className="list-row stacked" key={index}>
              <input
                className="field-textarea"
                value={section.heading}
                onChange={(event) => {
                  const next = [...dynamicSections];
                  next[index] = { ...next[index], heading: event.currentTarget.value };
                  setDynamicSections(next);
                }}
                maxLength={80}
                placeholder="Card heading"
              />
              <textarea
                className="field-textarea"
                rows={2}
                value={section.content}
                onChange={(event) => {
                  const next = [...dynamicSections];
                  next[index] = { ...next[index], content: event.currentTarget.value };
                  setDynamicSections(next);
                }}
                maxLength={400}
                placeholder="Card content"
              />
              <button
                className="btn-ghost small"
                type="button"
                onClick={() => setDynamicSections(dynamicSections.filter((_, i) => i !== index))}
              >
                Remove this card
              </button>
            </div>
          ))}
          <button
            className="btn-ghost small"
            type="button"
            onClick={() => setDynamicSections([...dynamicSections, { heading: "", content: "" }])}
          >
            Add another card
          </button>

          <div className="modal-actions">
            <button className="btn-call" type="submit" disabled={pending}>
              Save vision board content (replaces all of the above together)
            </button>
          </div>
        </form>
      </div>

      {/* ADD / DELETE — daily practice: list what exists, remove any item, add a new one. */}
      <div className="admin-edit-group">
        <h3>Daily practice</h3>
        {practiceItems.length ? (
          <ul className="admin-item-list">
            {practiceItems.map((item) => (
              <li key={item.id}>
                <span>
                  {item.title}
                  {item.detail ? ` — ${item.detail}` : ""}
                </span>
                <button
                  className="btn-ghost small"
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    run("Practice item removed", () => deleteAdminPractice(sessionId, item.id))
                  }
                >
                  Delete this item
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="modal-sub">No practice items currently showing for this user.</p>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run(
              "Daily practice item",
              () => addAdminPractice(sessionId, practiceTitle, practiceDuration),
              () => setPracticeTitle(""),
            );
          }}
        >
          <label htmlFor="adminPracticeTitle">Add a new practice item</label>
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
              Add (does not remove existing items)
            </button>
          </div>
        </form>
      </div>

      <div className="admin-edit-group">
        <h3>Recommendations</h3>
        {recoItems.length ? (
          <ul className="admin-item-list">
            {recoItems.map((item) => (
              <li key={item.reco_key}>
                <span>
                  {item.title}
                  {item.why_it_fits ? ` — ${item.why_it_fits}` : ""}
                </span>
                <button
                  className="btn-ghost small"
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    run("Recommendation removed", () =>
                      deleteAdminRecommendation(sessionId, item.reco_key),
                    )
                  }
                >
                  Delete this item
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="modal-sub">No recommendations currently showing for this user.</p>
        )}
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
          <label htmlFor="adminRecoTitle">Add a new recommendation</label>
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
              Add (does not remove existing items)
            </button>
          </div>
        </form>
      </div>

      {message && <p role="status">{message}</p>}
    </section>
  );
}
