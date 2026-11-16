"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isValidEmail, normalizeIndianMobile } from "@/lib/validate";
import PasswordInput from "./PasswordInput";

type Mode = "login" | "signup" | "forgot";

function withTimeout<T>(p: Promise<T>, ms = 20000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("This is taking too long. Check your connection and try again.")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export default function AuthForm() {
  const [mode, setMode] = useState<Mode>("login");
  const [nameState, setName] = useState("");
  const [mobileState, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [passwordState, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const formRef = useRef<HTMLFormElement>(null);

  // Phone/browser credential suggestions fill the fields without telling React. Copy whatever is in the
  // fields into state on page load, on autofill animation, and on any tap, so nothing looks "empty".
  function syncFromDom() {
    const f = formRef.current; if (!f) return;
    const get = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value;
    const e = get("email"), p = get("password"), n = get("name"), m = get("mobile");
    if (e !== undefined) setEmail((x) => (x === e ? x : e));
    if (p !== undefined) setPassword((x) => (x === p ? x : p));
    if (n !== undefined) setName((x) => (x === n ? x : n));
    if (m !== undefined) setMobile((x) => (x === m ? x : m));
  }
  useEffect(() => {
    const id = setInterval(syncFromDom, 400);
    const stop = setTimeout(() => clearInterval(id), 8000);
    return () => { clearInterval(id); clearTimeout(stop); };
  }, []);

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(""); setNotice("");
    // Read what is actually in the fields: phone autofill / password managers can fill them without
    // telling React, which left the state empty and made Log in look dead.
    const f = new FormData(e.currentTarget);
    const val = (k: string, fallback: string) => String(f.get(k) ?? fallback);
    const em = val("email", email).trim();
    const password = val("password", passwordState);
    const name = val("name", nameState), mobile = val("mobile", mobileState);
    if (!isValidEmail(em)) return setError("Enter a valid email address.");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: origin });
        if (error) throw error;
        setNotice("If that email has an account, a reset link is on its way.");
      } else if (mode === "login") {
        const { error } = await withTimeout(supabase.auth.signInWithPassword({ email: em, password }));
        if (error) throw error;
      } else {
        const nm = name.trim();
        if (nm.length < 2) return setError("Enter your full name.");
        const mob = normalizeIndianMobile(mobile);
        if (!mob) return setError("Enter a valid 10-digit Indian mobile number.");
        if (password.length < 6) return setError("Password must be at least 6 characters.");
        const { data, error } = await supabase.auth.signUp({
          email: em, password, options: { data: { full_name: nm, mobile: mob }, emailRedirectTo: origin },
        });
        if (error) throw error;
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          setError("That email is already registered. Please log in instead.");
        } else if (!data.session) {
          setNotice("Account created. Check your email and click the confirmation link, then log in.");
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong.";
      setError(/invalid login/i.test(msg) ? "Email or password is incorrect." : msg);
    } finally { setBusy(false); }
  }

  return (
    <form ref={formRef} className="card" method="post" action="#" onSubmit={submit} onAnimationStart={syncFromDom} onPointerDown={syncFromDom} noValidate>
      <h2 style={{ marginTop: 0 }}>{mode === "login" ? "Log in" : mode === "signup" ? "Create your account" : "Reset password"}</h2>
      {mode === "signup" && (<>
        <label htmlFor="name">Full name</label>
        <input id="name" type="text" autoComplete="name" name="name" value={nameState} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="mobile">Mobile number</label>
        <input id="mobile" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98765 43210" name="mobile" value={mobileState} onChange={(e) => setMobile(e.target.value)} />
      </>)}
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      {mode !== "forgot" && (<>
        <label htmlFor="password">Password</label>
        <PasswordInput id="password" autoComplete={mode === "login" ? "current-password" : "new-password"} name="password" value={passwordState} onChange={(e) => setPassword(e.target.value)} />
      </>)}
      {error && <div className="err" role="alert">{error}</div>}
      {notice && <div className="ok" role="status">{notice}</div>}
      <div style={{ height: 16 }} />
      <button type="submit" aria-busy={busy} disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Log in" : mode === "signup" ? "Sign up" : "Send reset link"}</button>
      <div className="row" style={{ marginTop: 10 }}>
        {mode !== "login" && <button type="button" className="link" onClick={() => { setMode("login"); setError(""); setNotice(""); }}>Back to log in</button>}
        {mode === "login" && <button type="button" className="link" onClick={() => { setMode("signup"); setError(""); setNotice(""); }}>Create an account</button>}
        {mode === "login" && <button type="button" className="link" onClick={() => { setMode("forgot"); setError(""); setNotice(""); }}>Forgot password?</button>}
      </div>
    </form>
  );
}
