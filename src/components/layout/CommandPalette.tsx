import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Search, ShieldAlert, X } from 'lucide-react';
import type { RepoReport } from '../../core/types';

interface CommandPaletteProps {
  open: boolean;
  report: RepoReport;
  onClose: () => void;
  onSelectFile: (filePath: string) => void;
}

/**
 * Keyboard-triggered command palette.
 * Deliberately renders with ZERO open/close animation for instant feel.
 */
export function CommandPalette({
  open,
  report,
  onClose,
  onSelectFile,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      inputRef.current?.focus();
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedFiles = report.files
      .filter(
        (f) =>
          !q ||
          f.path.toLowerCase().includes(q) ||
          f.district.toLowerCase().includes(q) ||
          f.language.toLowerCase().includes(q)
      )
      .sort((a, b) => b.riskScore - a.riskScore || b.lines - a.lines)
      .slice(0, 14)
      .map((f) => ({
        id: `file:${f.path}`,
        kind: 'file' as const,
        title: f.path,
        meta: `${f.language} · ${f.lines} LOC`,
        severity: f.highestSeverity,
        filePath: f.path,
      }));

    const matchedFindings = report.findings
      .filter(
        (f) =>
          q.length > 0 &&
          (f.title.toLowerCase().includes(q) ||
            f.ruleId.toLowerCase().includes(q) ||
            f.filePath.toLowerCase().includes(q))
      )
      .slice(0, 6)
      .map((f) => ({
        id: `finding:${f.id}`,
        kind: 'finding' as const,
        title: f.title,
        meta: `${f.filePath}:${f.line}`,
        severity: f.severity,
        filePath: f.filePath,
      }));

    return [...matchedFindings, ...matchedFiles];
  }, [query, report]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (items.length ? (idx + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) => (items.length ? (idx - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      onSelectFile(items[activeIndex]!.filePath);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[14vh] px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search files and security findings"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--ink-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to a file, district, language, or security finding..."
            className="w-full bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="skyline-scroll max-h-[360px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-[var(--ink-muted)]">
              No matching files or findings.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectFile(item.filePath);
                  onClose();
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left ${
                  idx === activeIndex
                    ? 'bg-[var(--surface-hover)] text-[var(--ink)]'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {item.kind === 'finding' ? (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger)]" />
                  ) : (
                    <FileCode2 className="h-4 w-4 shrink-0 text-[var(--cerulean)]" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-medium">{item.title}</div>
                    <div className="truncate text-[11px] text-[var(--ink-muted)]">{item.meta}</div>
                  </div>
                </div>
                {item.severity && (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      item.severity === 'critical' || item.severity === 'high'
                        ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                        : item.severity === 'medium'
                          ? 'bg-[var(--caution-soft)] text-[var(--caution)]'
                          : 'bg-[var(--cerulean-soft)] text-[var(--cerulean)]'
                    }`}
                  >
                    {item.severity}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
