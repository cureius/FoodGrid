"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { forgotPin, resendForgotPin, resetPin } from "@/lib/api/auth";

type Step = "email" | "reset" | "done";

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{children}</label>;
}

function ForgotPinInner() {
  const params = useSearchParams();

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [challengeId, setChallengeId] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const canSubmitEmail = useMemo(() => email.trim().length > 3, [email]);
  const canSubmitReset = useMemo(
    () => otp.length === 6 && newPin.length === 6 && newPin === confirmPin,
    [otp, newPin, confirmPin]
  );

  async function onRequestCode(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmitEmail) return;
    setError(null);
    setInfo(null);
    try {
      setLoading(true);
      const res = await forgotPin({ email: email.trim() });
      setChallengeId(res.challengeId);
      setMaskedEmail(res.maskedEmail);
      setStep("reset");
    } catch (err: any) {
      setError(err?.message ?? "Could not send a reset code. Please check your email and try again.");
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
      const res = await resendForgotPin({ challengeId });
      setMaskedEmail(res.maskedEmail);
      setInfo("A new code is on its way.");
    } catch (err: any) {
      setError(err?.message ?? "Could not resend the code.");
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
      await resetPin({ challengeId, otp, newPin });
      setStep("done");
    } catch (err: any) {
      setError(err?.message ?? "Could not reset your PIN. Please check the code and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 420, margin: "0 auto" }}>
      <h1>{step === "done" ? "PIN reset" : "Forgot PIN?"}</h1>
      <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
        {step === "email" && "Enter your email and we'll send you a one-time code."}
        {step === "reset" && `Enter the code sent to ${maskedEmail || "your email"} and choose a new 6-digit PIN.`}
        {step === "done" && "Your PIN has been updated. You can log in with it now."}
      </p>

      {error ? <div style={{ color: "crimson", marginBottom: 12, fontSize: 14 }}>{error}</div> : null}
      {info ? <div style={{ color: "seagreen", marginBottom: 12, fontSize: 14 }}>{info}</div> : null}

      {step === "email" && (
        <form onSubmit={onRequestCode}>
          <FieldLabel>Email</FieldLabel>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            style={{ width: "100%", padding: 10, marginBottom: 12, boxSizing: "border-box" }}
            disabled={loading}
          />
          <button type="submit" disabled={!canSubmitEmail || loading} style={{ padding: "12px 16px", width: "100%" }}>
            {loading ? "Sending…" : "Send code"}
          </button>
        </form>
      )}

      {step === "reset" && (
        <form onSubmit={onReset}>
          <FieldLabel>6-digit code</FieldLabel>
          <input
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            placeholder="000000"
            style={{
              width: "100%",
              padding: 10,
              marginBottom: 12,
              boxSizing: "border-box",
              letterSpacing: 6,
              textAlign: "center",
              fontFamily: "monospace"
            }}
            disabled={loading}
          />
          <FieldLabel>New 6-digit PIN</FieldLabel>
          <input
            type="password"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            placeholder="000000"
            style={{
              width: "100%",
              padding: 10,
              marginBottom: 12,
              boxSizing: "border-box",
              letterSpacing: 6,
              textAlign: "center",
              fontFamily: "monospace"
            }}
            disabled={loading}
          />
          <FieldLabel>Confirm new PIN</FieldLabel>
          <input
            type="password"
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            placeholder="000000"
            style={{
              width: "100%",
              padding: 10,
              marginBottom: confirmPin.length > 0 && confirmPin !== newPin ? 6 : 12,
              boxSizing: "border-box",
              letterSpacing: 6,
              textAlign: "center",
              fontFamily: "monospace"
            }}
            disabled={loading}
          />
          {confirmPin.length > 0 && confirmPin !== newPin ? (
            <div style={{ color: "crimson", fontSize: 12, marginBottom: 12 }}>PINs don't match.</div>
          ) : null}

          <button type="submit" disabled={!canSubmitReset || loading} style={{ padding: "12px 16px", width: "100%" }}>
            {loading ? "Resetting…" : "Reset PIN"}
          </button>
          <button
            type="button"
            onClick={onResend}
            disabled={resending}
            style={{ padding: "10px 16px", width: "100%", marginTop: 8, background: "transparent" }}
          >
            {resending ? "Resending…" : "Didn't get a code? Resend"}
          </button>
        </form>
      )}

      {step === "done" && (
        <a href="/staff-login" style={{ display: "block", padding: "12px 16px", textAlign: "center" }}>
          Back to log in
        </a>
      )}

      {step !== "done" && (
        <div style={{ marginTop: 12, textAlign: "center" }}>
          <a href="/staff-login">Back to log in</a>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading…</div>}>
      <ForgotPinInner />
    </Suspense>
  );
}
