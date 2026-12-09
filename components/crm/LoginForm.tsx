"use client";

import { useState } from "react";
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";

type Props = {
  defaultEmail: string;
  authConfigured: boolean;
};

export function LoginForm({ defaultEmail, authConfigured }: Props) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Sign-in failed. Check your credentials.");
        setLoading(false);
        return;
      }
      window.location.href = "/";
    } catch {
      setError("Network error. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px] rounded-3xl border border-white/10 bg-[#15152c]/95 p-7 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-[#fff259] text-[#0d0d1e] shadow-md">
            <ShieldCheck className="size-6" />
          </div>
          <div>
            <p className="font-[family-name:var(--font-dm)] text-lg font-extrabold tracking-tight text-white">
              Magic Motion Studio
            </p>
            <p className="text-xs text-white/60">Private Leads &amp; Mail CRM</p>
          </div>
        </div>

        {!authConfigured && (
          <div className="mb-5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
            <p className="mb-1 font-bold text-amber-300">First-time setup needed</p>
            Add <code className="rounded bg-black/30 px-1.5 py-0.5 text-white">CRM_ADMIN_PASSWORD</code> and{" "}
            <code className="rounded bg-black/30 px-1.5 py-0.5 text-white">DATABASE_URL</code> in Vercel Environment
            Variables, then redeploy to sign in.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="crm-email" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-white/65">
              Admin Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-white/40" />
              <input
                id="crm-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-white/12 bg-[#0d0d1e] pl-10 pr-4 text-sm text-white outline-none transition focus:border-[#fff259]"
                placeholder="info@magicmotionstudio.com"
              />
            </div>
          </div>

          <div>
            <label htmlFor="crm-password" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-white/65">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-white/40" />
              <input
                id="crm-password"
                type={showPass ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-white/12 bg-[#0d0d1e] pl-10 pr-12 text-sm text-white outline-none transition focus:border-[#fff259]"
                placeholder="Enter studio password"
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                aria-label={showPass ? "Hide password" : "Show password"}
                className="absolute right-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-white/50 hover:text-white"
              >
                {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-xl bg-[#fff259] px-5 font-[family-name:var(--font-dm)] text-sm font-extrabold text-[#0d0d1e] transition hover:bg-[#ffe824] disabled:opacity-60"
          >
            {loading ? "Signing in..." : "Sign in to Studio CRM"}
          </button>
        </form>

        <p className="mt-6 text-center text-[11px] text-white/45">
          Protected by HttpOnly 30-day session cookie &amp; brute-force rate limiting.
        </p>
      </div>
    </div>
  );
}
