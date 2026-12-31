import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

export const ScrollEdgeControl: React.FC<{ dark: boolean }> = ({ dark }) => {
  const [progress, setProgress] = useState(0);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const update = (): void => {
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      setScrollable(maxScroll > 260);
      setProgress(maxScroll > 0 ? Math.min(100, Math.round((window.scrollY / maxScroll) * 100)) : 0);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const jumpTop = (): void => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const jumpBottom = (): void => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  };

  return (
    <>
      {/* Subtle 2px top scroll-progress hairline */}
      {scrollable && progress > 0 && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-50 h-[2px] pointer-events-none bg-transparent"
        >
          <div
            className="h-full bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-400 transition-[width] duration-100"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {/* Minimalistic right-corner hover pop-out (Jump to Top / Bottom) */}
      {scrollable && (
        <div className="group fixed bottom-20 lg:bottom-5 right-0 z-40 flex items-center">
          <div
            className={`flex items-center gap-1 rounded-l-full border border-r-0 pl-2 pr-1.5 py-1.5 shadow-lg backdrop-blur-md transition-all duration-200 translate-x-[calc(100%-18px)] group-hover:translate-x-0 focus-within:translate-x-0 ${
              dark
                ? 'bg-slate-900/90 border-slate-700/80 text-slate-200'
                : 'bg-white/95 border-slate-300 text-slate-800'
            }`}
          >
            <span
              className="mr-0.5 h-5 w-1 rounded-full bg-indigo-500/75 group-hover:bg-indigo-400 transition-colors"
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={jumpTop}
              title="Jump to Top"
              aria-label="Jump to Top"
              className="rounded-full p-1.5 hover:bg-indigo-500/20 text-indigo-400 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={jumpBottom}
              title="Jump to Bottom"
              aria-label="Jump to Bottom"
              className="rounded-full p-1.5 hover:bg-cyan-500/20 text-cyan-400 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
