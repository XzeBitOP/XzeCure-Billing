import { FormEvent, useState } from "react";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { auth } from "./firebase";
import { isAllowedStaffEmail } from "./auth";
import { CONTACT, LOGO_URL } from "./constants";

export default function LoginScreen({ target = "billing" }: { target?: "billing" | "consultation" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (!isAllowedStaffEmail(cred.user.email)) {
        await signOut(auth);
        setError("This account is not authorized for XzeCure staff tools.");
      }
    } catch (err: unknown) {
      const code = typeof err === "object" && err && "code" in err ? String((err as { code: string }).code) : "";
      if (
        code === "auth/invalid-credential" ||
        code === "auth/user-not-found" ||
        code === "auth/wrong-password" ||
        code === "auth/invalid-email"
      ) {
        setError("Invalid email or password.");
      } else if (code === "auth/operation-not-allowed") {
        setError("Email/password sign-in is not enabled in Firebase.");
      } else {
        setError("Login failed. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white rounded-[2rem] shadow-xl border border-slate-200 p-10">
        <div className="flex items-center gap-3 mb-8">
          <div className="bg-slate-900 p-2 rounded-2xl shadow-lg">
            <img src={LOGO_URL} className="w-8 h-8" alt="XzeCure" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-slate-900 leading-none">XzeCure Staff</h1>
            <span className="text-[10px] font-bold text-green-600 uppercase tracking-widest block mt-1">
              {target === "consultation" ? "Consultation Notes" : "Billing"}
            </span>
          </div>
        </div>
        <p className="text-sm text-slate-500 mb-6">
          {target === "consultation"
            ? "Sign in with your staff email to write consultation notes and prescriptions."
            : "Sign in with your staff email to use billing and consultation notes."}
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="email"
            required
            autoComplete="username"
            placeholder="Staff email"
            className="w-full p-4 bg-slate-50 border-none rounded-2xl outline-none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            required
            autoComplete="current-password"
            placeholder="Password"
            className="w-full p-4 bg-slate-50 border-none rounded-2xl outline-none"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="text-sm text-red-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full bg-slate-900 hover:bg-black text-white py-4 rounded-2xl font-bold transition-all active:scale-95 disabled:opacity-40"
          >
            {isSubmitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="text-xs text-slate-400 mt-6 text-center">
          Need help? {CONTACT.email}
        </p>
      </div>
    </div>
  );
}
