"use client";

import { useLinkStatus } from "next/link";

export default function TabStatus() {
  const { pending } = useLinkStatus();
  return (
    <span className="tab-status" role="status">
      {pending && <span className="sr-only">Loading</span>}
    </span>
  );
}
