import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth } from "./firebase";
import { isAllowedStaffEmail } from "./auth";
import LoginScreen from "./LoginScreen";
import BillingApp from "./BillingApp";
import Consultation from "./Consultation";

function isPrescriptionPath() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return path.toLowerCase() === "/dr";
}

function BillingGate() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (next) => {
      if (next && !isAllowedStaffEmail(next.email)) {
        await signOut(auth);
        setUser(null);
        setReady(true);
        return;
      }
      setUser(next);
      setReady(true);
    });
    return unsub;
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400 font-bold uppercase tracking-widest text-sm">
        Loading
      </div>
    );
  }

  if (!user) return <LoginScreen />;
  return <BillingApp user={user} />;
}

export default function App() {
  // /dr is a public staff tool for now; billing keeps its Firebase gate.
  if (isPrescriptionPath()) return <Consultation />;
  return <BillingGate />;
}
