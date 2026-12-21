import { ClipboardList, LogOut, ReceiptText, Stethoscope } from "lucide-react";
import { LOGO_URL } from "./constants";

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
    <header className="no-print print:hidden bg-slate-900 text-white">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-12 flex items-center gap-2 sm:gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <img src={LOGO_URL} alt="" className="w-6 h-6 rounded-md bg-white/10 p-0.5" />
          <span className="hidden sm:inline text-sm font-black tracking-tight">XzeCure Staff</span>
        </div>

        <nav aria-label="Staff tools" className="flex items-center gap-1 bg-white/10 rounded-xl p-1 min-w-0">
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
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                  active ? "bg-white text-slate-900 shadow-sm" : "text-white/75 hover:text-white hover:bg-white/10"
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
          <span className="hidden md:block text-xs text-white/60 truncate max-w-[220px]" title={username || undefined}>
            {username}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="flex items-center gap-1.5 text-xs font-bold text-white/75 hover:text-white px-2 py-1.5 rounded-lg hover:bg-white/10"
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
