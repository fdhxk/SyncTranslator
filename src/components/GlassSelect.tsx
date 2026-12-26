import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface GlassSelectOption {
  value: string;
  label: string;
  hint?: string;
  dot?: 'active' | 'muted' | 'warn';
}

interface GlassSelectProps {
  value: string;
  displayLabel: string;
  options: GlassSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  title?: string;
  prefixIcon?: React.ReactNode;
  statusDot?: 'active' | 'muted' | 'warn';
  footerAction?: {
    label: string;
    icon?: React.ReactNode;
    onClick: () => void;
  };
  align?: 'left' | 'right';
  compact?: boolean;
  minWidth?: number;
  menuWidth?: number;
}

export const GlassSelect: React.FC<GlassSelectProps> = ({
  value,
  displayLabel,
  options,
  onChange,
  ariaLabel,
  title,
  prefixIcon,
  statusDot,
  footerAction,
  align = 'left',
  compact = false,
  minWidth,
  menuWidth = 216,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(340, options.length * 32 + (footerAction ? 44 : 16));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    let left = align === 'right' ? rect.right - menuWidth : rect.left;
    left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, left));
    const top = openUpward ? Math.max(8, rect.top - estimatedHeight - 6) : rect.bottom + 6;
    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const selectedIdx = options.findIndex((o) => o.value === value);
    setHighlightIdx(selectedIdx);
  }, [open, options.length, value]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((idx) => (idx + 1) % Math.max(1, options.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((idx) => (idx <= 0 ? options.length - 1 : idx - 1));
      } else if (e.key === 'Enter' && highlightIdx >= 0 && highlightIdx < options.length) {
        e.preventDefault();
        onChange(options[highlightIdx].value);
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const onReposition = () => updatePosition();

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('blur', onReposition);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('blur', onReposition);
    };
  }, [open, highlightIdx, options, onChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`glass-trigger ${compact ? 'is-compact' : ''} ${open ? 'is-open' : ''}`}
        style={minWidth ? { minWidth } : undefined}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={title}
        onClick={() => setOpen((v) => !v)}
      >
        {statusDot ? <span className={`status-dot is-${statusDot}`} aria-hidden="true" /> : null}
        {prefixIcon ? <span className="glass-trigger-icon">{prefixIcon}</span> : null}
        <span className="glass-trigger-label">{displayLabel}</span>
        <ChevronDown size={12} strokeWidth={1.5} className="glass-trigger-chevron" />
      </button>

      {open && coords
        ? createPortal(
            <div
              ref={menuRef}
              className="glass-popover"
              role="listbox"
              aria-label={ariaLabel}
              style={{
                top: coords.top,
                left: coords.left,
                width: menuWidth,
              }}
            >
              <div className="glass-popover-list">
                {options.map((opt, idx) => {
                  const selected = opt.value === value;
                  const highlighted = idx === highlightIdx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`glass-popover-item ${selected ? 'is-selected' : ''} ${
                        highlighted ? 'is-highlighted' : ''
                      }`}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                    >
                      <span className="glass-popover-item-left">
                        {opt.dot ? (
                          <span className={`status-dot is-${opt.dot}`} aria-hidden="true" />
                        ) : null}
                        <span className="glass-popover-item-label">{opt.label}</span>
                      </span>
                      <span className="glass-popover-item-right">
                        {opt.hint ? <span className="glass-popover-hint">{opt.hint}</span> : null}
                        {selected ? <Check size={13} strokeWidth={1.75} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              {footerAction ? (
                <div className="glass-popover-footer">
                  <button
                    type="button"
                    className="glass-popover-action"
                    onClick={() => {
                      setOpen(false);
                      footerAction.onClick();
                    }}
                  >
                    {footerAction.icon ? <span>{footerAction.icon}</span> : null}
                    <span>{footerAction.label}</span>
                  </button>
                </div>
              ) : null}
            </div>,
            document.body
          )
        : null}
    </>
  );
};
