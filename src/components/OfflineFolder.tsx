import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, FolderOpen, Loader2, X } from 'lucide-react';
import { chooseFolder, clearFolderNotice, dismissFolderPrompt, getFolderState, loadFolder, reallowFolder, stopFolder, subscribeFolder } from '../lib/offlineFolder';

export const useFolder = () => useSyncExternalStore(subscribeFolder, getFolderState);
const primary = 'glass-pill px-3.5 py-2 text-xs font-bold bg-teal-800 text-white hover:bg-teal-900';
const ghost = 'glass-pill px-3.5 py-2 text-xs font-bold border border-slate-300 bg-white text-slate-800 hover:bg-slate-50';

/** Setting in the top bar. */
export function FolderSetting() {
  const s = useFolder();
  const [open, setOpen] = useState(false);
  if (!s.loaded) return null;
  return (
    <div className={s.supported ? 'relative' : 'relative hidden md:block'}>
      <button type="button" aria-expanded={open} aria-label="Offline folder settings" title={s.folder ? 'Saving PDFs to ' + s.folder : 'Offline folder'} onClick={() => setOpen(!open)}
        className="glass-pill relative flex items-center gap-1.5 text-xs font-bold text-white px-2.5 py-1.5 hover:bg-white/15">
        <FolderOpen className="w-4 h-4" aria-hidden="true" />
        <span className="hidden lg:inline max-w-[140px] truncate">{s.folder || 'Offline folder'}</span>
        {s.needsPermission && <span className="absolute top-0.5 right-1 w-2 h-2 rounded-full bg-amber-400" />}
      </button>
      {open && createPortal(
        <div role="dialog" aria-label="Offline folder" className="fixed top-14 right-3 z-50 w-80 max-w-[94vw] rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-800 shadow-xl print:hidden">
          <div className="flex items-center justify-between">
            <h2 className="font-black">Offline folder</h2>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="p-1 text-slate-600"><X className="w-4 h-4" /></button>
          </div>
          {!s.supported ? (
            <p className="mt-2 text-xs text-slate-700">Auto-saving PDFs to a folder needs Chrome or Edge on a computer. Here you can still use Save as PDF.</p>
          ) : s.folder ? (
            <>
              <p className="mt-2 text-xs text-slate-700">A copy of every consultation PDF is saved on this computer in</p>
              <p className="mt-1 font-bold break-words" data-testid="folder-name">{s.folder}</p>
              <p className="mt-1 text-xs text-slate-600">Sorted by year and month whenever you click Print or Save as PDF.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {s.needsPermission && <button type="button" className={primary} onClick={reallowFolder}>Re-allow folder</button>}
                <button type="button" className={ghost} onClick={chooseFolder}>Change folder</button>
                <button type="button" className={ghost} onClick={stopFolder}>Stop saving</button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-xs text-slate-700">Off. Choose a folder on this computer to keep a copy of every consultation PDF, sorted by year and month.</p>
              <button type="button" className={primary + ' mt-3'} onClick={chooseFolder}>Choose folder</button>
            </>
          )}
        </div>, document.body)}
    </div>
  );
}

export function FolderNotices() {
  const s = useFolder();
  useEffect(() => { void loadFolder(); }, []);
  const n = s.notice;
  const blocked = s.needsPermission && s.folder && (!n || n.kind === 'blocked');
  return createPortal(
    <div className="no-print print:hidden fixed left-4 bottom-20 z-50 w-96 max-w-[calc(100vw-2rem)] space-y-2">
      {s.showPrompt && (
        <div role="dialog" aria-label="Save consultation PDFs to a folder" data-testid="folder-prompt" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xl text-slate-900">
          <p className="flex gap-2.5 text-sm font-bold"><FolderOpen className="w-5 h-5 shrink-0 text-teal-800" />Save a copy of every consultation PDF to a folder on this computer?</p>
          <p className="mt-1.5 text-xs text-slate-700">Optional. Copies stay only on this computer, sorted by date. You can change this later from the folder icon at the top.</p>
          <p className="mt-1.5 text-xs text-slate-700">Pick a folder you created, such as "Patient Records". Browsers don't allow choosing the Desktop itself.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className={primary} onClick={chooseFolder}>Choose folder</button>
            <button type="button" className={ghost} onClick={dismissFolderPrompt}>Not now</button>
          </div>
        </div>
      )}
      {(n || blocked) && (
        <div role="status" data-testid="folder-notice" className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs font-semibold text-slate-900 shadow-xl">
          {n?.kind === 'saving' && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-teal-800" />}
          {n?.kind === 'saved' && <CheckCircle2 className="w-4 h-4 shrink-0 text-green-700" />}
          <span className="flex-1">{n ? n.text : 'Folder "' + s.folder + '" needs your permission again.'}</span>
          {blocked && <button type="button" className={primary + ' whitespace-nowrap'} onClick={reallowFolder}>Re-allow folder</button>}
          {!blocked && n?.kind !== 'saving' && <button type="button" aria-label="Dismiss" onClick={clearFolderNotice} className="p-1 text-slate-600"><X className="w-4 h-4" /></button>}
        </div>
      )}
    </div>, document.body);
}
