import type { ReactNode } from 'react';

export const inputCls =
  'glass-input w-full px-3 py-2 text-sm text-slate-900 shadow-sm transition-colors focus:border-teal-700 disabled:bg-slate-50';
export const textareaCls = `${inputCls} leading-relaxed resize-y`;
export const labelCls = 'block text-xs font-semibold text-slate-700 mb-1';

export function Card({
  title,
  icon,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title: string;
  icon?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`glass-card p-4 sm:p-5 ${className}`}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
            {icon}
            {title}
          </h2>
          {subtitle && <p className="text-xs text-slate-700 mt-0.5">{subtitle}</p>}
        </div>
        {actions && <div className="shrink-0 flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, htmlFor, children, className = '' }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className={labelCls}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** Toggle chip used for checklists (history, procedures, advice, red flags). */
export function ChipToggle({ label, active, onToggle, tone = 'green' }: { label: string; active: boolean; onToggle: () => void; tone?: 'green' | 'red' }) {
  const on = tone === 'red' ? 'bg-red-50 border-red-400 text-red-900' : 'bg-teal-50 border-teal-600 text-teal-950';
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={`glass-pill px-3 py-1.5 text-xs font-semibold border ${
        active ? on : 'bg-white/90 border-slate-300 text-slate-800 hover:bg-white'
      }`}
    >
      {active ? '✓ ' : ''}
      {label}
    </button>
  );
}
