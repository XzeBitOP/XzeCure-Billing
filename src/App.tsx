import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth } from "./firebase";
import { isAllowedStaffEmail } from "./auth";
import LoginScreen from "./LoginScreen";
import BillingApp from "./BillingApp";
import Consultation from "./Consultation";
import StaffTopBar, { type StaffSection } from "./StaffTopBar";

/** /dr and /consultation open Consultation Notes; everything else opens Billing. */
export function sectionFromPath(pathname: string): StaffSection {
  const path = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  return path === "/dr" || path === "/consultation" ? "consultation" : "billing";
}

const SECTION_PATH: Record<StaffSection, string> = { billing: "/", consultation: "/dr" };

function StaffHub({ user }: { user: User }) {
  const [section, setSection] = useState<StaffSection>(() => sectionFromPath(window.location.pathname));

  // Keep the screen in sync with the back/forward buttons.
  useEffect(() => {
    const onPop = () => setSection(sectionFromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    document.title = section === "consultation" ? "XzeCure | Consultation Notes" : "XzeCure | Billing";
  }, [section]);

  const navigate = useCallback((next: StaffSection) => {
    if (next === section) return;
    if (sectionFromPath(window.location.pathname) !== next) {
      window.history.pushState({ section: next }, "", SECTION_PATH[next]);
    }
    setSection(next);
    window.scrollTo(0, 0);
  }, [section]);

  return (
    <>
      <StaffTopBar section={section} email={user.email} onNavigate={navigate} onSignOut={() => signOut(auth)} />
      {section === "consultation" ? <Consultation user={user} /> : <BillingApp user={user} />}
    </>
  );
}

/** Every staff page, including the prescription tool, sits behind the same Firebase staff login. */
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

  if (!user) return <LoginScreen target={sectionFromPath(window.location.pathname)} />;
  return <StaffHub user={user} />;
}
