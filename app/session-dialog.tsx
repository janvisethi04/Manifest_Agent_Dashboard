"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

export default function SessionDialog({
  children,
  returnTo,
}: {
  children: ReactNode;
  returnTo: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  function dismiss() {
    ref.current?.close();
    router.replace(returnTo, { scroll: false });
  }

  return (
    <dialog
      ref={ref}
      className="session-dialog"
      aria-labelledby="sessions-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="session-sheet">
        <button type="button" className="session-close" aria-label="Close sessions" onClick={dismiss}>
          <X size={19} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
