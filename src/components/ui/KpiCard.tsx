import React from 'react';

interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
  cardCls: string;
  mutedCls: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  sub,
  accent = '',
  cardCls,
  mutedCls,
}) => (
  <div className={`rounded-2xl border p-4 ${cardCls}`}>
    <div className={`text-[11px] font-semibold ${mutedCls}`}>{label}</div>
    <div className={`mt-1 font-mono text-xl font-extrabold ${accent}`}>{value}</div>
    {sub && <div className={`mt-0.5 text-[11px] ${mutedCls}`}>{sub}</div>}
  </div>
);