"use client";
import { useState } from "react";

export default function Copy({ url }: { url: string }) {
  const [message, setMessage] = useState("");
  return (
    <>
      <button
        className="secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setMessage("Copied");
          } catch {
            setMessage("Copy unavailable. Open the board to copy its link.");
          }
        }}
      >
        Copy link
      </button>
      <span role="status">{message}</span>
    </>
  );
}
