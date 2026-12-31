import React from 'react';

export interface MobileNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  badge?: number;
  onClick: () => void;
}

interface MobileBottomNavProps {
  dark: boolean;
  items: MobileNavItem[];
  ariaLabel?: string;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  dark,
  items,
  ariaLabel = 'Mobile Navigation',
}) => {
  if (items.length === 0) return null;
  return (
    <nav
      aria-label={ariaLabel}
      className={`lg:hidden fixed bottom-0 inset-x-0 z-40 border-t backdrop-blur-md pb-safe ${
        dark
          ? 'bg-[#0B1120]/95 border-slate-800 text-slate-300'
          : 'bg-white/95 border-slate-200 text-slate-600'
      }`}
    >
      <div
        className="grid mx-auto max-w-lg px-1 pt-1.5 pb-1"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 px-1 text-[10px] font-bold transition cursor-pointer min-h-[46px] ${
              item.active
                ? dark
                  ? 'text-indigo-300 bg-indigo-500/15'
                  : 'text-indigo-600 bg-indigo-50'
                : dark
                ? 'text-slate-400 active:bg-slate-800/80'
                : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              {item.icon}
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center leading-none">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </span>
            <span className="truncate max-w-full leading-tight">{item.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
};
