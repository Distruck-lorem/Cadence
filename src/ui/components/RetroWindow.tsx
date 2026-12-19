import React from 'react';
import { X } from 'lucide-react';

interface RetroModalShellProps {
  title: string;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const RetroModalShell: React.FC<RetroModalShellProps> = ({
  title,
  icon,
  onClose,
  children,
  maxWidthClass = 'sm:max-w-lg',
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#05070F]/80 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        className={`relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-xl border-2 border-[#4768FF]/70 bg-[#14192C] shadow-[5px_5px_0px_#05070F] sm:rounded-xl ${maxWidthClass}`}
      >
        <div className="flex items-center justify-between border-b-[1.5px] border-[#334070] bg-[#1C233D] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {icon && <span className="shrink-0 text-[#8BA2FF]">{icon}</span>}
            <h2 className="truncate font-pixel text-[11px] uppercase tracking-wider text-[#ECF0FF]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="pixel-btn inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] border-[1.5px] border-[#334070] bg-[#14192C] text-[#97A6D4] shadow-[2px_2px_0px_#05070F] hover:border-[#7C95FF] hover:text-[#ECF0FF]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

interface RetroToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}

export const RetroToggle: React.FC<RetroToggleProps> = ({
  checked,
  onChange,
  label,
  description,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center justify-between gap-3 rounded-lg border-[1.5px] border-[#334070] bg-[#1C233D] px-3.5 py-2.5 text-left transition hover:border-[#7C95FF]"
  >
    <div className="min-w-0">
      <div className="text-sm font-semibold text-[#ECF0FF]">{label}</div>
      {description && <div className="text-xs text-[#97A6D4]">{description}</div>}
    </div>
    <span
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[6px] border-[1.5px] transition ${
        checked
          ? 'border-[#7C95FF] bg-[#4768FF]'
          : 'border-[#334070] bg-[#0B0E1A]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-[3px] bg-[#ECF0FF] shadow-[1px_1px_0px_#05070F] transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </span>
  </button>
);
