import { Compass, Focus, Layers, RotateCcw, ShieldAlert } from 'lucide-react';
import type { LanguageStat, RepoFile } from '../../core/types';
import type { SkylineMode } from './SkylineScene';

interface SkylineHUDProps {
  mode: SkylineMode;
  onModeChange: (mode: SkylineMode) => void;
  focusMode: boolean;
  onToggleFocus: () => void;
  hasSelection: boolean;
  onResetCamera: () => void;
  hoveredFile: RepoFile | null;
  topLanguages: LanguageStat[];
  riskCounts: { critical: number; high: number; medium: number; info: number };
  onOpenScanner: () => void;
}

export function SkylineHUD({
  mode,
  onModeChange,
  focusMode,
  onToggleFocus,
  hasSelection,
  onResetCamera,
  hoveredFile,
  topLanguages,
  riskCounts,
  onOpenScanner,
}: SkylineHUDProps) {
  const flaggedTotal = riskCounts.critical + riskCounts.high;

  return (
    <>
      {/* Top-left view mode controls */}
      <div className="pointer-events-none fixed left-4 top-[72px] z-20 flex flex-wrap items-center gap-2">
        <div className="hud-surface pointer-events-auto inline-flex items-center gap-0.5 rounded-lg p-1">
          <button
            type="button"
            onClick={() => onModeChange('architecture')}
            className={`btn-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${
              mode === 'architecture'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Architecture
          </button>
          <button
            type="button"
            onClick={() => onModeChange('xray')}
            className={`btn-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${
              mode === 'xray'
                ? 'bg-[var(--danger)] text-white'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Security X-Ray
            {flaggedTotal > 0 && (
              <span
                className={`tabular-nums rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                  mode === 'xray'
                    ? 'bg-white/25 text-white'
                    : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                }`}
              >
                {flaggedTotal}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleFocus}
          disabled={!hasSelection}
          title={hasSelection ? 'Isolate connected files' : 'Select a building first'}
          className={`hud-surface btn-press pointer-events-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45 ${
            focusMode && hasSelection
              ? 'border-[var(--cerulean)] text-[var(--cerulean)]'
              : 'text-[var(--ink-secondary)] hover:text-[var(--ink)]'
          }`}
        >
          <Focus className="h-3.5 w-3.5" />
          Focus
        </button>

        <button
          type="button"
          onClick={onResetCamera}
          title="Reset camera (R)"
          className="hud-surface btn-press pointer-events-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </button>
      </div>

      {/* Bottom-left hover readout & legend */}
      <div className="pointer-events-none fixed bottom-4 left-4 z-20 flex max-w-sm flex-col gap-2">
        {hoveredFile && (
          <div className="hud-surface pointer-events-none rounded-lg px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate font-mono text-xs font-medium text-[var(--ink)]">
                {hoveredFile.path}
              </span>
              {hoveredFile.highestSeverity && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    hoveredFile.highestSeverity === 'critical' ||
                    hoveredFile.highestSeverity === 'high'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                      : hoveredFile.highestSeverity === 'medium'
                        ? 'bg-[var(--caution-soft)] text-[var(--caution)]'
                        : 'bg-[var(--cerulean-soft)] text-[var(--cerulean)]'
                  }`}
                >
                  {hoveredFile.highestSeverity}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{hoveredFile.language}</span>
              <span>{hoveredFile.lines} LOC</span>
              <span>{hoveredFile.imports.length} imports</span>
              <span>{hoveredFile.importedBy.length} refs</span>
            </div>
          </div>
        )}

        <div className="hud-surface pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
          {mode === 'architecture' ? (
            <>
              {topLanguages.slice(0, 5).map((lang) => (
                <span key={lang.language} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ backgroundColor: lang.color }}
                  />
                  {lang.language}
                </span>
              ))}
              <span className="ml-1 inline-flex items-center gap-1 text-[var(--ink-muted)]">
                <Compass className="h-3 w-3" /> Height = LOC · Glow = activity
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--critical)]" />
                Critical ({riskCounts.critical})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--danger)]" />
                High ({riskCounts.high})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--caution)]" />
                Medium ({riskCounts.medium})
              </span>
              <button
                type="button"
                onClick={onOpenScanner}
                className="btn-press ml-1 font-medium text-[var(--accent)] hover:underline"
              >
                Open full report
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bottom-right compact shortcuts hint (hidden when inspector drawer is open) */}
      {!hasSelection && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-10 hidden items-center gap-2 text-[11px] text-[var(--ink-muted)] md:flex">
          <kbd className="hud-surface rounded px-1.5 py-0.5 font-mono text-[10px]">Drag</kbd>
          <span>orbit</span>
          <kbd className="hud-surface rounded px-1.5 py-0.5 font-mono text-[10px]">Ctrl+K</kbd>
          <span>search</span>
          <kbd className="hud-surface rounded px-1.5 py-0.5 font-mono text-[10px]">X</kbd>
          <span>X-Ray</span>
          <kbd className="hud-surface rounded px-1.5 py-0.5 font-mono text-[10px]">R</kbd>
          <span>reset</span>
        </div>
      )}
    </>
  );
}
