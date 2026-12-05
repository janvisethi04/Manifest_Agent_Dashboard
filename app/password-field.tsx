"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export default function PasswordField() {
  const [show, setShow] = useState(false);
  return (
    <div className="password-field">
      <input
        name="password"
        type={show ? "text" : "password"}
        autoComplete="current-password"
        required
      />
      <button
        type="button"
        className="eye-toggle"
        onClick={() => setShow((value) => !value)}
        aria-label={show ? "Hide password" : "Show password"}
      >
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}
