"use client";

import { useState } from "react";

export default function BoardImage({ profileId, sessionId }: { profileId: string; sessionId: string }) {
  const [failed, setFailed] = useState(false);
  const src = `/api/admin/board-image?${new URLSearchParams({ profile_id: profileId, call_id: sessionId })}`;

  if (failed) {
    return <p className="modal-sub">Board image couldn&apos;t be loaded for this session yet.</p>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- proxied, non-static admin-only image
    <img
      src={src}
      alt="Vision board"
      className="board-inline-image"
      style={{ maxWidth: "100%", borderRadius: 12 }}
      onError={() => setFailed(true)}
    />
  );
}
