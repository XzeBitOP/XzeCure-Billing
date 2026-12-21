import { FormEvent, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { CONTACT, LOGO_URL } from "./constants";
import { login } from "./lib/staffSession";

export default function LoginScreen({
  target = "billing",
  onSignedIn,
}: {
  target?: "billing" | "consultation" | "camp";
  onSignedIn: (username: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError("");
    setIsSubmitting(true);
    const result = await login(username, password);
    setIsSubmitting(false);
    if (result.ok) {
      setPassword("");
      onSignedIn(result.username);
    } else {
      setError(result.error);
    }
  };

  const field =
    "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 outline-none transition focus:border-green-600 focus:ring-2 focus:ring-green-600/20";

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="bg-slate-900 p-2 rounded-xl">
            <img src={LOGO_URL} className="w-8 h-8" alt="XzeCure" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-slate-900 leading-none">XzeCure Staff</h1>
            <span className="text-[10px] font-bold text-green-600 uppercase tracking-widest block mt-1">
              {target === "consultation" ? "Consultation Notes" : target === "camp" ? "Camp Batch" : "Billing"}
            </span>
          </div>
        </div>
        <p className="text-sm text-slate-500 mb-5">Sign in with your username and password.</p>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="login-username" className="block text-xs font-bold text-slate-700 mb-1.5">Username</label>
            <input
              id="login-username"
              name="username"
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              className={field}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                className={`${field} pr-12`}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 px-3 text-slate-500 hover:text-slate-800"
              >
                {showPassword ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
              </button>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-red-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={isSubmitting || !username.trim() || !password}
            className="w-full bg-slate-900 hover:bg-black text-white py-3.5 rounded-xl font-bold transition-all active:scale-[0.98] disabled:opacity-40"
          >
            {isSubmitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="text-xs text-slate-400 mt-6 text-center">Need help? {CONTACT.email}</p>
      </div>
    </div>
  );
}
