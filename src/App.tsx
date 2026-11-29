import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth } from "./firebase";
import { isAllowedStaffEmail } from "./auth";
import LoginScreen from "./LoginScreen";
import BillingApp from "./BillingApp";

export default function App() {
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
