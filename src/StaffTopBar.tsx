import { ClipboardList, LogOut, ReceiptText, Stethoscope } from "lucide-react";
import { LOGO_URL } from "./constants";
import { FolderSetting } from "./components/OfflineFolder";

export type StaffSection = "billing" | "consultation" | "camp";

const TABS: Array<{ id: StaffSection; label: string; short: string; href: string; Icon: typeof ReceiptText }> = [
  { id: "billing", label: "Billing", short: "Billing", href: "/", Icon: ReceiptText },
  { id: "consultation", label: "Consultation Notes", short: "Consultation", href: "/dr", Icon: Stethoscope },
  { id: "camp", label: "Camp Batch", short: "Camp", href: "/camp", Icon: ClipboardList },
];

/** Compact switcher shown on every signed-in staff page. Never printed. */
export default function StaffTopBar({
  section,
  username,
  onNavigate,
  onSignOut,
}: {
  section: StaffSection;
  username: string | null;
  onNavigate: (section: StaffSection) => void;
  onSignOut: () => void;
}) {
  return (
    <header className="no-print print:hidden glass-header sticky top-0 z-30 text-white">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-12 flex items-center gap-2 sm:gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <img src={LOGO_URL} alt="" className="w-6 h-6 rounded-full bg-white/15 p-0.5" />
          <span className="hidden sm:inline text-sm font-black tracking-tight">XzeCure Staff</span>
        </div>

        <nav aria-label="Staff tools" className="flex items-center gap-1 bg-white/12 rounded-full p-1 min-w-0">
          {TABS.map(({ id, label, short, href, Icon }) => {
            const active = id === section;
            return (
              <a
                key={id}
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  onNavigate(id);
                }}
                className={`glass-pill flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-bold whitespace-nowrap ${
                  active ? "bg-white text-slate-900 shadow-sm" : "text-white hover:bg-white/15"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{label}</span>
              </a>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2 min-w-0">
          <FolderSetting />
          <span className="hidden md:block text-xs text-white/90 truncate max-w-[220px]" title={username || undefined}>
            {username}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="glass-pill flex items-center gap-1.5 text-xs font-bold text-white px-2.5 py-1.5 hover:bg-white/15"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
