"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { adminForgotPassword, adminResendForgotPassword, adminResetPassword } from "@/lib/api/admin";

type Step = "email" | "reset" | "done";

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "12px 12px",
  borderRadius: 10,
  border: "1px solid var(--border-light)",
  outline: "none",
  background: "var(--component-bg)",
  color: "var(--text-primary)",
  boxSizing: "border-box"
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 13,
  fontWeight: 600,
  color: "var(--text-secondary)",
  marginBottom: 8
};

function loginPathForRole(role: string | null) {
  if (role === "tenant-admin") return "/tenant-admin-login";
  if (role === "client-admin") return "/client-admin/login";
  return "/client-admin/login";
}

function AdminForgotPasswordInner() {
  const params = useSearchParams();
  const role = params.get("role");
  const backHref = loginPathForRole(role);

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const canSubmitEmail = useMemo(() => email.trim().length > 3, [email]);
  const canSubmitReset = useMemo(
    () => otp.trim().length === 6 && newPassword.length >= 8 && newPassword === confirmPassword,
    [otp, newPassword, confirmPassword]
  );

  async function onRequestCode(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmitEmail) return;
    setError(null);
    setInfo(null);
    try {
      setLoading(true);
      const res = await adminForgotPassword({ email: email.trim() });
      setChallengeId(res.challengeId);
      setMaskedEmail(res.maskedEmail);
      setStep("reset");
    } catch (e: any) {
      setError(e?.message ?? "Could not send a reset code. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function onResend() {
    if (!challengeId) return;
    setError(null);
    setInfo(null);
    try {
      setResending(true);
      const res = await adminResendForgotPassword({ challengeId });
      setMaskedEmail(res.maskedEmail);
      setInfo("A new code is on its way.");
    } catch (e: any) {
      setError(e?.message ?? "Could not resend the code.");
    } finally {
      setResending(false);
    }
  }

  async function onReset(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmitReset) return;
    setError(null);
    try {
      setLoading(true);
      await adminResetPassword({ challengeId, otp: otp.trim(), newPassword });
      setStep("done");
    } catch (e: any) {
      setError(e?.message ?? "Could not reset your password. Please check the code and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "var(--bg-app)"
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 440,
          borderRadius: 16,
          background: "var(--bg-surface)",
          boxShadow: "var(--shadow-lg)",
          border: "1px solid var(--border-light)",
          padding: 20
        }}
      >
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, color: "var(--primary)", fontWeight: 700, letterSpacing: 0.6 }}>
            FOODGRID
          </div>
          <h1 style={{ margin: "6px 0 0", fontSize: 22, letterSpacing: -0.2, color: "var(--text-primary)" }}>
            {step === "done" ? "Password reset" : "Forgot your password?"}
          </h1>
          <div style={{ marginTop: 6, color: "var(--text-secondary)", fontSize: 13 }}>
            {step === "email" && "Enter your admin email and we'll send you a reset code."}
            {step === "reset" && `Enter the code sent to ${maskedEmail || "your email"} and choose a new password.`}
            {step === "done" && "Your password has been updated. You can sign in now."}
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            style={{
              marginBottom: 12,
              padding: "10px 12px",
              borderRadius: 12,
              background: "var(--danger-light)",
              border: "1px solid var(--danger)",
              color: "var(--danger)",
              fontSize: 13
            }}
          >
            {error}
          </div>
        ) : null}

        {info ? (
          <div
            style={{
              marginBottom: 12,
              padding: "10px 12px",
              borderRadius: 12,
              background: "var(--success-light, rgba(16,185,129,0.1))",
              border: "1px solid var(--success, #10b981)",
              color: "var(--success, #10b981)",
              fontSize: 13
            }}
          >
            {info}
          </div>
        ) : null}

        {step === "email" && (
          <form onSubmit={onRequestCode} style={{ display: "grid", gap: 12 }}>
            <div>
              <label style={labelStyle}>Email</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                placeholder="admin@company.com"
                style={inputStyle}
                disabled={loading}
              />
            </div>
            <button
              type="submit"
              disabled={!canSubmitEmail || loading}
              style={{
                width: "100%",
                marginTop: 4,
                padding: "12px 14px",
                borderRadius: 12,
                border: "0",
                background: loading || !canSubmitEmail ? "var(--primary-light)" : "var(--primary)",
                color: "white",
                fontWeight: 700,
                cursor: loading || !canSubmitEmail ? "not-allowed" : "pointer"
              }}
            >
              {loading ? "Sending…" : "Send reset code"}
            </button>
          </form>
        )}

        {step === "reset" && (
          <form onSubmit={onReset} style={{ display: "grid", gap: 12 }}>
            <div>
              <label style={labelStyle}>6-digit code</label>
              <input
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                placeholder="000000"
                style={{ ...inputStyle, letterSpacing: 6, textAlign: "center", fontFamily: "monospace" }}
                disabled={loading}
              />
            </div>
            <div>
              <label style={labelStyle}>New password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                style={inputStyle}
                disabled={loading}
              />
            </div>
            <div>
              <label style={labelStyle}>Confirm new password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Repeat your new password"
                style={inputStyle}
                disabled={loading}
              />
              {confirmPassword.length > 0 && confirmPassword !== newPassword ? (
                <div style={{ marginTop: 6, fontSize: 12, color: "var(--danger)" }}>Passwords don't match.</div>
              ) : null}
            </div>
            <button
              type="submit"
              disabled={!canSubmitReset || loading}
              style={{
                width: "100%",
                marginTop: 4,
                padding: "12px 14px",
                borderRadius: 12,
                border: "0",
                background: loading || !canSubmitReset ? "var(--primary-light)" : "var(--primary)",
                color: "white",
                fontWeight: 700,
                cursor: loading || !canSubmitReset ? "not-allowed" : "pointer"
              }}
            >
              {loading ? "Resetting…" : "Reset password"}
            </button>
            <button
              type="button"
              onClick={onResend}
              disabled={resending}
              style={{
                width: "100%",
                padding: "10px 14px",
                borderRadius: 12,
                border: "1px solid var(--border-light)",
                background: "transparent",
                color: "var(--text-secondary)",
                fontWeight: 600,
                cursor: resending ? "not-allowed" : "pointer",
                fontSize: 13
              }}
            >
              {resending ? "Resending…" : "Didn't get a code? Resend"}
            </button>
          </form>
        )}

        {step === "done" && (
          <a
            href={backHref}
            style={{
              display: "block",
              textAlign: "center",
              width: "100%",
              marginTop: 4,
              padding: "12px 14px",
              borderRadius: 12,
              background: "var(--primary)",
              color: "white",
              fontWeight: 700,
              textDecoration: "none"
            }}
          >
            Back to sign in
          </a>
        )}

        {step !== "done" && (
          <div style={{ marginTop: 16, textAlign: "center" }}>
            <a href={backHref} style={{ fontSize: 13, color: "var(--text-tertiary)" }}>
              Back to sign in
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading…</div>}>
      <AdminForgotPasswordInner />
    </Suspense>
  );
}
