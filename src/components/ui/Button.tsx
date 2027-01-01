import React from 'react';

export type ButtonVariant =
  | 'primary'
  | 'brand'
  | 'success'
  | 'danger'
  | 'warning'
  | 'secondary'
  | 'ghost';

export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  dark?: boolean;
}

const SIZE_CLS: Record<ButtonSize, string> = {
  xs: 'rounded-lg px-2.5 py-1 text-[11px] gap-1',
  sm: 'rounded-xl px-3 py-1.5 text-xs gap-1.5',
  md: 'rounded-xl px-4 py-2 text-xs gap-1.5',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'sm',
  dark = true,
  className = '',
  type = 'button',
  children,
  ...rest
}) => {
  const variantCls =
    variant === 'brand'
      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow'
      : variant === 'primary'
      ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm'
      : variant === 'success'
      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
      : variant === 'danger'
      ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm'
      : variant === 'warning'
      ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-sm'
      : variant === 'secondary'
      ? dark
        ? 'border border-slate-700/80 bg-slate-900/60 hover:bg-slate-800/80 text-slate-200'
        : 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
      : dark
      ? 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900';

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-bold disabled:opacity-40 ${SIZE_CLS[size]} ${variantCls} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
};
