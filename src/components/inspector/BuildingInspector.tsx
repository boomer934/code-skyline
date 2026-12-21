import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  buildFileExplainPrompt,
  streamCompletion,
  type AIProviderConfig,
} from '../../core/aiAdapter';
import type { RepoFile, SecurityFinding } from '../../core/types';

interface BuildingInspectorProps {
  file: RepoFile | null;
  findings: SecurityFinding[];
  repoName: string;
  aiConfig: AIProviderConfig;
  onClose: () => void;
  onNavigateToFile: (path: string) => void;
  onOpenAI: () => void;
  onOpenScannerForFile: (path: string) => void;
}

export function BuildingInspector({
  file,
  findings,
  repoName,
  aiConfig,
  onClose,
  onNavigateToFile,
  onOpenAI,
  onOpenScannerForFile,
}: BuildingInspectorProps) {
  const [aiText, setAiText] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Reset AI explanation when switching buildings
  useEffect(() => {
    abortRef.current?.abort();
    setAiText('');
    setAiError(null);
    setAiLoading(false);
    setShowSource(false);
  }, [file?.path]);

  const handleExplain = async () => {
    if (!file) return;
    if (!aiConfig.enabled) {
      onOpenAI();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAiText('');
    setAiError(null);
    setAiLoading(true);

    try {
      const messages = buildFileExplainPrompt(file, repoName);
      await streamCompletion(
        aiConfig,
        messages,
        (chunk) => setAiText((prev) => prev + chunk),
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setAiError(err instanceof Error ? err.message : 'AI explanation failed.');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const preset = AI_PROVIDER_PRESETS[aiConfig.presetId];
  const open = file !== null;

  return (
    <aside
      aria-label="Building inspector"
      className={`drawer-surface skyline-scroll fixed bottom-0 right-0 top-[56px] z-20 flex w-full max-w-[390px] flex-col overflow-y-auto ${
        open ? 'drawer-open' : 'drawer-closed'
      }`}
    >
      {file && (
        <div className="flex flex-col gap-5 p-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-mono text-sm font-semibold text-[var(--ink)]">
                  {file.name}
                </span>
                <span className="shrink-0 rounded border border-[var(--border-strong)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--ink-muted)]">
                  {file.role}
                </span>
              </div>
              <p className="mt-1 break-all font-mono text-[11px] text-[var(--ink-muted)]">
                {file.path}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="btn-press shrink-0 rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Core metrics strip */}
          <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)]">
            <div className="bg-[var(--surface)] px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">
                Lines
              </div>
              <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold text-[var(--ink)]">
                {file.lines}
              </div>
            </div>
            <div className="bg-[var(--surface)] px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">
                Complexity
              </div>
              <div className="tabular-nums mt-0.5 font-mono text-sm font-semibold text-[var(--ink)]">
                {file.complexity}
              </div>
            </div>
            <div className="bg-[var(--surface)] px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">
                District
              </div>
              <div className="mt-0.5 truncate font-mono text-xs font-semibold text-[var(--ink)]">
                {file.district}
              </div>
            </div>
          </div>

          {/* Commit heat bar */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="text-[var(--ink-secondary)]">Activity heat</span>
              <span className="tabular-nums font-mono text-[var(--ink-muted)]">
                {Math.round(file.commitHeat * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface)]">
              <div
                className="progress-strip h-full rounded-full bg-[var(--accent)]"
                style={{ transform: `scaleX(${Math.max(0.04, file.commitHeat)})` }}
              />
            </div>
          </div>

          {/* Security findings for this building */}
          {findings.length > 0 && (
            <div className="border-t border-[var(--border)] pt-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--danger)]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {findings.length} security finding{findings.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenScannerForFile(file.path)}
                  className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                >
                  Open in scanner
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>
              <div className="flex flex-col divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                {findings.map((f) => (
                  <div key={f.id} className="p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--ink)]">{f.title}</span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                          f.severity === 'critical' || f.severity === 'high'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                            : f.severity === 'medium'
                              ? 'bg-[var(--caution-soft)] text-[var(--caution)]'
                              : 'bg-[var(--cerulean-soft)] text-[var(--cerulean)]'
                        }`}
                      >
                        {f.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      Line {f.line} — {f.explanation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI Tour Guide */}
          <div className="border-t border-[var(--border)] pt-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--ink)]">
                AI Architecture Guide
              </span>
              {aiLoading ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--surface)]"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleExplain}
                  className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-ink)]"
                >
                  <Sparkles className="h-3 w-3" />
                  {aiConfig.enabled
                    ? aiText
                      ? 'Re-explain'
                      : `Explain (${preset.shortLabel})`
                    : 'Connect AI'}
                </button>
              )}
            </div>

            {aiError && (
              <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-2.5 text-xs text-[var(--danger)]">
                {aiError}
              </div>
            )}

            {aiText ? (
              <div className="whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {aiText}
              </div>
            ) : (
              !aiError &&
              !aiLoading && (
                <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                  {aiConfig.enabled
                    ? `Ready with ${preset.label} (${aiConfig.model}). Click Explain for a concise breakdown of this file.`
                    : 'Connect Basalt (.basalt), llama.cpp (.gguf), Ollama, or a cloud API key to explain buildings directly inside the skyline.'}
                </p>
              )
            )}
          </div>

          {/* Dependencies */}
          <div className="border-t border-[var(--border)] pt-4">
            <div className="mb-2 text-xs font-semibold text-[var(--ink)]">
              Imports ({file.imports.length})
            </div>
            {file.imports.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">No internal imports resolved.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {file.imports.map((dep) => (
                  <button
                    key={dep}
                    type="button"
                    onClick={() => onNavigateToFile(dep)}
                    className="btn-press rounded-md border border-[var(--border)] bg-[var(--cerulean-soft)] px-2 py-1 font-mono text-[11px] text-[var(--cerulean)] hover:border-[var(--cerulean)]"
                  >
                    {dep.split('/').pop()}
                  </button>
                ))}
              </div>
            )}

            <div className="mb-2 mt-4 text-xs font-semibold text-[var(--ink)]">
              Imported by ({file.importedBy.length})
            </div>
            {file.importedBy.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">No files reference this module.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {file.importedBy.map((dep) => (
                  <button
                    key={dep}
                    type="button"
                    onClick={() => onNavigateToFile(dep)}
                    className="btn-press rounded-md border border-[var(--border)] bg-[var(--accent-soft)] px-2 py-1 font-mono text-[11px] text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    {dep.split('/').pop()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Source preview */}
          <div className="border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={() => setShowSource((s) => !s)}
              className="btn-press flex w-full items-center justify-between text-xs font-semibold text-[var(--ink)]"
            >
              <span>Source preview</span>
              {showSource ? (
                <ChevronDown className="h-4 w-4 text-[var(--ink-muted)]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[var(--ink-muted)]" />
              )}
            </button>
            {showSource && (
              <pre className="skyline-scroll mt-2.5 max-h-72 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                {file.content
                  ? file.content.split(/\r?\n/).slice(0, 140).join('\n')
                  : '// File content was outside the deep-scan fetch budget.'}
              </pre>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
