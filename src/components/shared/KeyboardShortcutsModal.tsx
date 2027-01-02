import React, { useMemo, useState } from 'react';
import { ArrowRight, Keyboard, Search } from 'lucide-react';
import type { NavSection, PortalMode } from '../../types/hrms.types';
import { QUICK_JUMP_REGISTRY } from '../../config/quickJumpRegistry';
import { Modal } from '../ui/Modal';

export interface KeyboardShortcutsModalProps {
  dark: boolean;
  portal: PortalMode;
  onClose: () => void;
  onJump?: (nav: NavSection, subTab?: string) => void;
}

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: 'Ctrl + K / ⌘ + K', desc: 'Open Global Quick Search (Agency Ops)' },
  { keys: 'Alt + T', desc: 'Toggle Light / Dark Theme' },
  { keys: 'Alt + D', desc: 'Toggle Table Density (Compact ↔ Comfortable)' },
  { keys: 'Alt + M', desc: 'Mute / Unmute UI Feedback Sound' },
  { keys: 'Shift + ?', desc: 'Open Keyboard Shortcuts & Quick Jump' },
  { keys: 'Esc', desc: 'Close active Modal, Drawer or Popover' },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  dark,
  portal,
  onClose,
  onJump,
}) => {
  const [q, setQ] = useState('');
  const bdr = dark ? 'border-slate-700/80' : 'border-slate-200';
  const muted = dark ? 'text-slate-400' : 'text-slate-500';
  const inp = dark
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const matches = useMemo(() => {
    const clean = q.trim().toLowerCase();
    if (!clean) return QUICK_JUMP_REGISTRY;
    return QUICK_JUMP_REGISTRY.filter(
      (item) =>
        item.label.toLowerCase().includes(clean) ||
        item.category.toLowerCase().includes(clean) ||
        item.keywords.some((kw) => kw.includes(clean))
    );
  }, [q]);

  return (
    <Modal
      title="Keyboard Shortcuts & Quick Jump"
      subtitle="Power-user navigation across ApxioHRMS (press Esc anytime to close)"
      onClose={onClose}
      dark={dark}
      maxW="max-w-xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${bdr}`}>
              <span className={muted}>{s.desc}</span>
              <kbd className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${bdr}`}>
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>

        {portal === 'agency' && onJump && (
          <div className={`pt-3 border-t space-y-2.5 ${bdr}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold flex items-center gap-1.5 text-indigo-400">
                <Keyboard className="w-4 h-4" /> Jump Directly to Deep Module / Register
              </span>
            </div>
            <div className="relative">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter DPDP, RCMDOM, Rule 53, F&F, Auditors, Master Rules..."
                className={`w-full rounded-xl border pl-8 pr-3 py-2 text-xs outline-none ${inp}`}
              />
            </div>
            <div className="max-h-56 overflow-y-auto space-y-1">
              {matches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onJump(item.nav, item.subTab);
                    onClose();
                  }}
                  className={`w-full rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer ${bdr} ${
                    dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">{item.label}</div>
                    <div className={`text-[10px] ${muted}`}>{item.category}</div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
