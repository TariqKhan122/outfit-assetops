"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ComponentProps, useId, useState } from "react";

type Mode = "login" | "redeem-access" | "change-password";

const labels = {
  login: "Sign in",
  "redeem-access": "Set password",
  "change-password": "Change password",
};
const failures: Record<number, string> = {
  400: "Check the fields and try again.",
  401: "The credentials or access code did not match.",
  403: "This request could not be verified.",
  409: "Your account changed. Sign in again.",
  429: "Too many attempts. Try again later.",
};

function PasswordField({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-control">
        <input {...props} id={id} type={visible ? "text" : "password"} />
        <button
          type="button"
          className="secondary"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          onClick={() => setVisible(!visible)}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}

export function SessionForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setFeedback("");
    try {
      const data = Object.fromEntries(new FormData(form));
      const response = await fetch(`/api/v1/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        setFeedback(
          failures[response.status] ??
            "The identity service is unavailable. Try again shortly.",
        );
        return;
      }
      form.reset();
      if (mode === "login") {
        router.replace("/workspace");
        router.refresh();
      } else {
        router.replace("/sign-in?updated=1");
        router.refresh();
      }
    } catch {
      setFeedback("The identity service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form-stack">
      {mode === "login" && (
        <label>
          Work email{" "}
          <input
            type="email"
            placeholder="Enter your email"
            name="email"
            autoComplete="username"
            maxLength={254}
            required
          />
        </label>
      )}
      {mode === "redeem-access" && (
        <PasswordField
          label="Access code"
          name="token"
          autoComplete="off"
          minLength={43}
          maxLength={43}
          required
        />
      )}
      {mode === "change-password" && (
        <PasswordField
          label="Current password"
          name="currentPassword"
          autoComplete="current-password"
          maxLength={128}
          required
        />
      )}
      <PasswordField
        label={mode === "login" ? "Password" : "New password"}
        name={mode === "change-password" ? "newPassword" : "password"}
        autoComplete={mode === "login" ? "current-password" : "new-password"}
        placeholder={mode === "login" ? "Enter your password" : undefined}
        minLength={mode === "login" ? undefined : 12}
        maxLength={128}
        required
        aria-describedby={mode === "login" ? undefined : "password-length"}
      />
      {mode !== "login" && (
        <p id="password-length">Use at least 12 characters.</p>
      )}
      {mode === "login" && <Link href="/activate">Forgot password?</Link>}
      {feedback && (
        <p role="alert" className="error-text">
          {feedback}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Please wait…" : labels[mode]}
      </button>
    </form>
  );
}

export function SignOut() {
  const router = useRouter();
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST" });
      if (response.ok || response.status === 401) {
        router.replace("/sign-in");
        router.refresh();
      } else setFeedback("Sign-out failed. Try again.");
    } catch {
      setFeedback("The identity service could not be reached.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" disabled={busy} onClick={signOut}>
        {busy ? "Signing out…" : "Sign out"}
      </button>
      {feedback && (
        <p role="alert" className="error-text">
          {feedback}
        </p>
      )}
    </div>
  );
}
