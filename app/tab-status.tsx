"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

export default function TabStatus() {
  const { pending } = useLinkStatus();
  return (
    <span className="tab-status" role="status">
      {pending && <Loader2 size={13} className="spin" aria-label="Loading" />}
    </span>
  );
}
