import { useCallback, useEffect, useState } from "react";
import LoginScreen from "./LoginScreen";
import BillingApp from "./BillingApp";
import Consultation from "./Consultation";
import CampBatch from "./CampBatch";
import StaffTopBar, { type StaffSection } from "./StaffTopBar";
import { checkSession, logout } from "./lib/staffSession";
import { FolderNotices } from "./components/OfflineFolder";

/** /dr and /consultation open Consultation Notes; everything else opens Billing. */
export function sectionFromPath(pathname: string): StaffSection {
  const path = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  if (path === "/camp") return "camp";
  return path === "/dr" || path === "/consultation" ? "consultation" : "billing";
}

const SECTION_PATH: Record<StaffSection, string> = { billing: "/", consultation: "/dr", camp: "/camp" };

function StaffHub({ username, onSignedOut }: { username: string; onSignedOut: () => void }) {
  const [section, setSection] = useState<StaffSection>(() => sectionFromPath(window.location.pathname));

  // Keep the screen in sync with the back/forward buttons.
  useEffect(() => {
    const onPop = () => setSection(sectionFromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    document.title = section === "consultation" ? "XzeCure | Consultation Notes" : section === "camp" ? "XzeCure | Camp Batch" : "XzeCure | Billing";
  }, [section]);

  const navigate = useCallback((next: StaffSection) => {
    if (next === section) return;
    if (sectionFromPath(window.location.pathname) !== next) {
      window.history.pushState({ section: next }, "", SECTION_PATH[next]);
    }
    setSection(next);
    window.scrollTo(0, 0);
  }, [section]);

  const signOut = async () => {
    await logout();
    onSignedOut();
  };

  return (
    <>
      <StaffTopBar section={section} username={username} onNavigate={navigate} onSignOut={signOut} />
      <FolderNotices />
      {section === "consultation" ? <Consultation /> : section === "camp" ? <CampBatch /> : <BillingApp />}
    </>
  );
}

/** Every staff page, including the prescription tool, sits behind the same username/password login. */
export default function App() {
  const [username, setUsername] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    checkSession().then((s) => {
      if (cancelled) return;
      setUsername(s.authenticated ? s.username || "Kenil" : null);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) {
    return (
      <div className="glass-page min-h-screen flex items-center justify-center text-slate-700 font-bold uppercase tracking-widest text-sm">
        Loading
      </div>
    );
  }

  if (!username) return <LoginScreen target={sectionFromPath(window.location.pathname)} onSignedIn={setUsername} />;
  return <StaffHub username={username} onSignedOut={() => setUsername(null)} />;
}
