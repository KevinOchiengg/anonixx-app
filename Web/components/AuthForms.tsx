"use client";
import { storedInvite } from "@/lib/shareLink";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import GoogleButton, { GOOGLE_CLIENT_ID } from "./GoogleButton";
import {
  AuthHead, AuthShell, Field, IcCheck, IcGift, IcLock, IcMail, IcUser,
  PasswordInput, StrengthMeter, SubmitButton,
} from "./AuthUI";

// The current ?next=/?ref= carried over to the other auth page. Read after mount so the
// server and browser render the same link first.
function useCarry(): string {
  const [q, setQ] = useState("");
  useEffect(() => { setQ(window.location.search); }, []);
  return q;
}

function nextPath(): string {
  if (typeof window === "undefined") return "/";
  const n = new URLSearchParams(window.location.search).get("next");
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Mirrors Frontend/src/utils/anonymousName.js (and the backend's _ANON_NAME_RE).
const NAME_CHARS = `[a-zA-Z0-9\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]`;
const NAME_WORD = `${NAME_CHARS}+(?:[_\\-]${NAME_CHARS}+)*`;
const NAME_RE = new RegExp(`^(?=.{3,30}$)(?=.*[a-zA-Z])${NAME_WORD}(?: ${NAME_WORD})*$`, "u");
const NAME_HINT = "3–30 characters with at least one letter. Dashes and underscores only between letters or numbers.";

const GENDERS = [
  { id: "male", label: "Male", symbol: "♂" },
  { id: "female", label: "Female", symbol: "♀" },
  { id: "nonbinary", label: "Non-binary", symbol: "⚧" },
];

// Friendlier copy for the errors people actually hit (same as the app's toasts).
function loginError(msg: string) {
  const m = msg.toLowerCase();
  if (m.includes("not found") || m.includes("invalid") || m.includes("incorrect")) return "Incorrect email or password.";
  if (m.includes("network") || m.includes("fetch")) return "Check your internet and try again.";
  return msg || "Something went wrong. Please try again.";
}

function GenderChips({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <div className="au-field">
      <span className="au-label solo">Gender</span>
      <div className="au-chips" role="group" aria-label="Gender">
        {GENDERS.map((g) => (
          <button key={g.id} type="button" className="au-chip" aria-pressed={value === g.id} onClick={() => onChange(g.id)}>
            {g.symbol}&nbsp; {g.label}
          </button>
        ))}
      </div>
      {error ? <p className="au-err">{error}</p> : <p className="au-hint">Sets your avatar until you add a photo.</p>}
    </div>
  );
}

function Terms({ agree, setAgree }: { agree: boolean; setAgree: (v: boolean) => void }) {
  return (
    <label className="au-check">
      <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
      <span>I&apos;m 18 or older and I agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</span>
    </label>
  );
}

type GoogleHold = { token: string; email: string };

// Google button under an "or" rule. Existing accounts go straight in; a new
// person is handed to onNew to finish (Google doesn't share their age).
function GoogleSection({ text, onNew, onError }: {
  text: "signin_with" | "signup_with";
  onNew: (hold: GoogleHold) => void;
  onError: (msg: string) => void;
}) {
  const { googleLogin } = useAuth();
  const router = useRouter();

  async function onToken(token: string) {
    onError("");
    try {
      const r = await googleLogin(token);
      if (r.status === "ok") router.replace(nextPath());
      else onNew({ token, email: r.email });
    } catch (err) {
      onError((err as Error).message);
    }
  }

  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <>
      <div className="au-or">or</div>
      <GoogleButton onToken={onToken} text={text} />
    </>
  );
}

function GoogleFinish({ hold, refCode, onBack }: { hold: GoogleHold; refCode: string; onBack: () => void }) {
  const { googleLogin } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [gender, setGender] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const errs: Record<string, string> = {};
    const name = username.trim();
    if (name && !NAME_RE.test(name)) errs.username = NAME_HINT;
    if (!gender) errs.gender = "Pick one";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await googleLogin(hold.token, {
        adult_confirmed: true,
        username: name || undefined,
        gender,
        referral_code: refCode || undefined,
      });
      router.replace(nextPath());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthShell scroll>
      <AuthHead title="One last thing" sub={`Signing up as ${hold.email}. Pick a name and confirm you're 18+.`} />
      <form className="au-form" onSubmit={submit} noValidate>
        <Field label="Anonymous name" optional icon={<IcUser />} error={errors.username} hint="What everyone sees. Your Google name and photo stay hidden. Skip it and we'll pick one.">
          <input type="text" maxLength={30} autoComplete="off" placeholder="what should we call you?" value={username} onChange={(e) => setUsername(e.target.value.replace(/ {2,}/g, " "))} />
          {NAME_RE.test(username.trim()) ? <IcCheck /> : null}
        </Field>
        <GenderChips value={gender} onChange={(v) => { setGender(v); setErrors((p) => ({ ...p, gender: "" })); }} error={errors.gender} />
        <Terms agree={agree} setAgree={setAgree} />
        {error ? <div className="au-alert">{error}</div> : null}
        <SubmitButton busy={busy} disabled={!agree}>Create Account</SubmitButton>
      </form>
      <p className="au-alt" style={{ marginTop: 20 }}><button type="button" onClick={onBack}>Use a different account</button></p>
    </AuthShell>
  );
}

export function LoginForm() {
  const { login, user, ready } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hold, setHold] = useState<GoogleHold | null>(null);
  const carry = useCarry();

  useEffect(() => {
    if (ready && user) router.replace(nextPath());
  }, [ready, user, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const em = email.trim();
    if (!em) { setError("Email is required"); return; }
    if (!EMAIL_RE.test(em)) { setError("Enter a valid email address"); return; }
    if (!password) { setError("Password is required."); return; }
    setBusy(true);
    try {
      await login(em.toLowerCase(), password);
      router.replace(nextPath());
    } catch (err) {
      setError(loginError((err as Error).message));
      setBusy(false);
    }
  }

  if (hold) return <GoogleFinish hold={hold} refCode="" onBack={() => setHold(null)} />;

  const signupHref = `/signup${carry}`;
  return (
    <AuthShell>
      <AuthHead title="Welcome back" sub="Your confessions are waiting for you." />
      <form className="au-form" onSubmit={submit} noValidate>
        <Field label="Email" icon={<IcMail />}>
          <input type="email" autoComplete="email" maxLength={254} placeholder="your@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" icon={<IcLock />}>
          <PasswordInput value={password} onChange={setPassword} placeholder="Enter your password" autoComplete="current-password" />
        </Field>
        <Link href="/forgot-password" className="au-forgot">forgot password?</Link>
        {error ? <div className="au-alert">{error}</div> : null}
        <SubmitButton busy={busy}>Sign In</SubmitButton>
      </form>
      {GOOGLE_CLIENT_ID ? <GoogleSection text="signin_with" onNew={setHold} onError={setError} /> : <div className="au-or">or</div>}
      <p className="au-alt">New here?&nbsp; <Link href={signupHref}>Create an account</Link></p>
      <p className="au-foot">Anonymous. Safe. Yours.</p>
    </AuthShell>
  );
}

/** `embedded`: shown as a slide in the feed, so it stays put after signing up instead of navigating. */
export function SignupForm({ embedded = false }: { embedded?: boolean } = {}) {
  const { signup, user, ready } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [gender, setGender] = useState("");
  const [refCode, setRefCode] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [hold, setHold] = useState<GoogleHold | null>(null);
  const carry = useCarry();

  useEffect(() => {
    setRefCode((new URLSearchParams(window.location.search).get("ref") || storedInvite()).toUpperCase().slice(0, 20));
  }, []);
  useEffect(() => {
    if (ready && user && !embedded) router.replace(nextPath());
  }, [ready, user, router, embedded]);

  const clear = (k: string) => { if (errors[k]) setErrors((p) => ({ ...p, [k]: "" })); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const errs: Record<string, string> = {};
    const name = username.trim();
    const em = email.trim();
    if (name && !NAME_RE.test(name)) errs.username = NAME_HINT;
    if (!em) errs.email = "Email is required";
    else if (!EMAIL_RE.test(em)) errs.email = "Enter a valid email address";
    if (!password) errs.password = "Password is required";
    else if (password.length < 8) errs.password = "Minimum 8 characters";
    if (!confirm) errs.confirm = "Please confirm your password";
    else if (confirm !== password) errs.confirm = "Passwords do not match";
    if (!gender) errs.gender = "Pick one";
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the errors above."); return; }
    setBusy(true);
    try {
      await signup({
        email: em.toLowerCase(),
        password,
        username: name || undefined,
        adult_confirmed: true,
        gender,
        referral_code: refCode.trim() || undefined,
      });
      if (!embedded) router.replace(nextPath());
    } catch (err) {
      const msg = (err as Error).message || "";
      const m = msg.toLowerCase();
      if (m.includes("email") && (m.includes("exist") || m.includes("already registered"))) {
        setErrors((p) => ({ ...p, email: "Already in use" }));
        setError("An account with this email already exists.");
      } else if (m.includes("already taken")) {
        setErrors((p) => ({ ...p, username: "Already taken" }));
        setError("That name is taken. Try a different one.");
      } else if (m.includes("username")) {
        setErrors((p) => ({ ...p, username: msg }));
        setError(msg);
      } else if (m.includes("18+")) {
        setError("Anonixx is for adults 18+.");
      } else {
        setError(m.includes("network") || m.includes("fetch") ? "Check your internet and try again." : msg || "Something went wrong. Please try again.");
      }
      setBusy(false);
    }
  }

  if (hold) return <GoogleFinish hold={hold} refCode={refCode} onBack={() => setHold(null)} />;

  const loginHref = `/login${carry}`;
  return (
    <AuthShell scroll embedded={embedded}>
      <AuthHead title="Create account" sub="No names. No judgment. Just what's real." />
      <form className="au-form" onSubmit={submit} noValidate>
        <Field label="Anonymous name" optional icon={<IcUser />} error={errors.username}
          hint="What everyone sees. No real names. Skip it and we'll pick one.">
          <input type="text" maxLength={30} autoComplete="off" placeholder="what should we call you?" value={username}
            onChange={(e) => { setUsername(e.target.value.replace(/ {2,}/g, " ")); clear("username"); }} />
          {NAME_RE.test(username.trim()) && !errors.username ? <IcCheck /> : null}
        </Field>
        <Field label="Email" icon={<IcMail />} error={errors.email}>
          <input type="email" autoComplete="email" maxLength={254} placeholder="your@email.com" value={email}
            onChange={(e) => { setEmail(e.target.value); clear("email"); }} />
        </Field>
        <Field label="Password" icon={<IcLock />} error={errors.password} after={<StrengthMeter pw={password} />}>
          <PasswordInput value={password} onChange={(v) => { setPassword(v); clear("password"); }} placeholder="Min. 8 characters" autoComplete="new-password" />
        </Field>
        <Field label="Confirm password" icon={<IcLock />} error={errors.confirm}>
          <PasswordInput value={confirm} onChange={(v) => { setConfirm(v); clear("confirm"); }} placeholder="Re-enter your password" autoComplete="new-password" />
        </Field>
        <GenderChips value={gender} onChange={(v) => { setGender(v); setErrors((p) => ({ ...p, gender: "" })); }} error={errors.gender} />
        <Field label="Referral code" optional icon={<IcGift />}>
          <input type="text" autoComplete="off" maxLength={20} placeholder="e.g. ABC12XYZ" value={refCode}
            onChange={(e) => setRefCode(e.target.value.toUpperCase())} />
          {refCode.length >= 4 ? <IcCheck /> : null}
        </Field>
        <Terms agree={agree} setAgree={setAgree} />
        {error ? <div className="au-alert">{error}</div> : null}
        <SubmitButton busy={busy} disabled={!agree}>Create Account</SubmitButton>
      </form>
      <GoogleSection text="signup_with" onNew={setHold} onError={setError} />
      <p className="au-alt" style={{ marginTop: 20 }}>Already have an account?&nbsp; <Link href={loginHref}>Sign In</Link></p>
      <p className="au-terms">Free to join. You get 33 coins on us.</p>
    </AuthShell>
  );
}
