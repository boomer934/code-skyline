import { useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  buildFindingTriagePrompt,
  buildRepoExecutivePrompt,
  streamCompletion,
  type AIProviderConfig,
} from '../../core/aiAdapter';
import type { FindingSeverity, RepoReport, SecurityFinding } from '../../core/types';

interface QuickScannerViewProps {
  report: RepoReport;
  aiConfig: AIProviderConfig;
  initialFilter?: string;
  onInspectInSkyline: (filePath: string) => void;
  onOpenAI: () => void;
}

const SEVERITY_TABS: Array<{ id: 'all' | FindingSeverity; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'critical', label: 'Critical' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'info', label: 'Info' },
];

export function QuickScannerView({
  report,
  aiConfig,
  initialFilter = '',
  onInspectInSkyline,
  onOpenAI,
}: QuickScannerViewProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | FindingSeverity>('all');
  const [search, setSearch] = useState(initialFilter);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const first = report.findings[0]?.id;
    return first ? new Set([first]) : new Set();
  });

  const [triageMap, setTriageMap] = useState<Record<string, string>>({});
  const [triageLoadingId, setTriageLoadingId] = useState<string | null>(null);
  const [execSummary, setExecSummary] = useState('');
  const [execLoading, setExecLoading] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const execAbortRef = useRef<AbortController | null>(null);

  const filteredFindings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (
        q &&
        !f.title.toLowerCase().includes(q) &&
        !f.filePath.toLowerCase().includes(q) &&
        !f.category.toLowerCase().includes(q) &&
        !f.ruleId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [report.findings, severityFilter, search]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExecSummary = async () => {
    if (!aiConfig.enabled) {
      onOpenAI();
      return;
    }
    execAbortRef.current?.abort();
    const controller = new AbortController();
    execAbortRef.current = controller;
    setExecSummary('');
    setExecError(null);
    setExecLoading(true);
    try {
      await streamCompletion(
        aiConfig,
        buildRepoExecutivePrompt(report),
        (chunk) => setExecSummary((prev) => prev + chunk),
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setExecError(err instanceof Error ? err.message : 'Summary failed.');
      }
    } finally {
      setExecLoading(false);
    }
  };

  const handleVerifyFinding = async (finding: SecurityFinding) => {
    if (!aiConfig.enabled) {
      onOpenAI();
      return;
    }
    setExpandedIds((prev) => new Set(prev).add(finding.id));
    setTriageLoadingId(finding.id);
    setTriageMap((prev) => ({ ...prev, [finding.id]: '' }));

    try {
      await streamCompletion(
        aiConfig,
        buildFindingTriagePrompt(finding, `${report.metadata.owner}/${report.metadata.name}`),
        (chunk) =>
          setTriageMap((prev) => ({
            ...prev,
            [finding.id]: (prev[finding.id] ?? '') + chunk,
          }))
      );
    } catch (err) {
      setTriageMap((prev) => ({
        ...prev,
        [finding.id]: `Error: ${err instanceof Error ? err.message : 'AI verification failed.'}`,
      }));
    } finally {
      setTriageLoadingId(null);
    }
  };

  const preset = AI_PROVIDER_PRESETS[aiConfig.presetId];
  const verdictMeta =
    report.risk.verdict === 'high'
      ? {
          label: 'High Risk Signals',
          icon: ShieldAlert,
          tone: 'text-[var(--danger)] bg-[var(--danger-soft)] border-[var(--danger)]/35',
        }
      : report.risk.verdict === 'review'
        ? {
            label: 'Review Recommended',
            icon: ShieldQuestion,
            tone: 'text-[var(--caution)] bg-[var(--caution-soft)] border-[var(--caution)]/35',
          }
        : {
            label: 'Low Static Risk',
            icon: ShieldCheck,
            tone: 'text-[var(--safe)] bg-[var(--safe-soft)] border-[var(--safe)]/35',
          };

  const VerdictIcon = verdictMeta.icon;

  return (
    <main className="skyline-scroll h-[calc(100vh-56px)] overflow-y-auto pt-[56px] pb-16">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-6 md:px-8">
        {/* Repo Header + Verdict */}
        <section className="flex flex-col gap-4 border-b border-[var(--border)] pb-6 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-[var(--ink)]">
                {report.metadata.owner}/{report.metadata.name}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${verdictMeta.tone}`}
              >
                <VerdictIcon className="h-3.5 w-3.5" />
                {verdictMeta.label}
              </span>
              {report.metadata.source === 'demo' && (
                <span className="rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                  Sample repo
                </span>
              )}
            </div>
            {report.metadata.description && (
              <p className="mt-2 max-w-[68ch] text-sm text-[var(--ink-secondary)]">
                {report.metadata.description}
              </p>
            )}
            <div className="tabular-nums mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[var(--ink-muted)]">
              <span>
                Deep-scanned{' '}
                <strong className="font-mono text-[var(--ink)]">
                  {report.coverage.deepScannedFiles}/{report.coverage.totalFiles}
                </strong>{' '}
                files
              </span>
              <span>
                <strong className="font-mono text-[var(--ink)]">
                  {report.totalLines.toLocaleString()}
                </strong>{' '}
                LOC
              </span>
              <span>
                <strong className="font-mono text-[var(--ink)]">
                  {report.edges.length}
                </strong>{' '}
                dependency links
              </span>
              <span>
                Score{' '}
                <strong className="font-mono text-[var(--ink)]">{report.risk.score}</strong>
                /100
              </span>
              {report.metadata.url && (
                <a
                  href={report.metadata.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--cerulean)] hover:underline"
                >
                  GitHub
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {execLoading ? (
              <button
                type="button"
                onClick={() => execAbortRef.current?.abort()}
                className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)]"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop summary
              </button>
            ) : (
              <button
                type="button"
                onClick={handleExecSummary}
                className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {aiConfig.enabled
                  ? `AI Summary (${preset.shortLabel})`
                  : 'Connect AI for Summary'}
              </button>
            )}
          </div>
        </section>

        {/* Language composition strip */}
        <section>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--surface)]">
            {report.languages.slice(0, 8).map((lang) => (
              <div
                key={lang.language}
                style={{
                  width: `${Math.max(1.5, lang.percentage)}%`,
                  backgroundColor: lang.color,
                }}
                title={`${lang.language}: ${lang.percentage}% (${lang.lines} LOC)`}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
            {report.languages.slice(0, 6).map((lang) => (
              <span key={lang.language} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-[3px]"
                  style={{ backgroundColor: lang.color }}
                />
                {lang.language} {lang.percentage}%
              </span>
            ))}
          </div>
        </section>

        {/* Optional streamed AI executive summary */}
        {(execSummary || execError) && (
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="mb-1.5 text-xs font-semibold text-[var(--ink)]">
              AI Executive Assessment · {preset.label}
            </div>
            {execError ? (
              <p className="text-xs text-[var(--danger)]">{execError}</p>
            ) : (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--ink-secondary)]">
                {execSummary}
              </p>
            )}
          </section>
        )}

        {/* Filter bar */}
        <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">
            {SEVERITY_TABS.map((tab) => {
              const count =
                tab.id === 'all'
                  ? report.findings.length
                  : report.risk.counts[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSeverityFilter(tab.id)}
                  className={`btn-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums ${
                    severityFilter === tab.id
                      ? 'bg-[var(--panel-solid)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                  <span className="font-mono text-[10px] opacity-75">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 focus-within:border-[var(--accent)]">
            <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rule, file, category..."
              className="w-52 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
          </div>
        </section>

        {/* Findings list (hairline rows, zero card soup) */}
        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-solid)]">
          {filteredFindings.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <ShieldCheck className="mx-auto h-7 w-7 text-[var(--safe)]" />
              <p className="mt-2 text-sm font-medium text-[var(--ink)]">
                {report.findings.length === 0
                  ? 'No static risk patterns triggered in scanned files.'
                  : 'No findings match the current filter.'}
              </p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                Always review the coverage and limitations note below before running untrusted code.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {filteredFindings.map((finding) => {
                const expanded = expandedIds.has(finding.id);
                const triageText = triageMap[finding.id];
                const isTriaging = triageLoadingId === finding.id;

                const sevTone =
                  finding.severity === 'critical'
                    ? 'bg-[var(--critical-soft)] text-[var(--critical)]'
                    : finding.severity === 'high'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                      : finding.severity === 'medium'
                        ? 'bg-[var(--caution-soft)] text-[var(--caution)]'
                        : 'bg-[var(--cerulean-soft)] text-[var(--cerulean)]';

                return (
                  <div key={finding.id} className="transition-colors hover:bg-[var(--surface)]/55">
                    <div className="flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center md:justify-between">
                      <button
                        type="button"
                        onClick={() => toggleExpand(finding.id)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                      >
                        {expanded ? (
                          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                        ) : (
                          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${sevTone}`}
                            >
                              {finding.severity}
                            </span>
                            <span className="text-sm font-medium text-[var(--ink)]">
                              {finding.title}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)]">
                            <span>
                              {finding.filePath}:{finding.line}
                            </span>
                            <span>·</span>
                            <span>{finding.category}</span>
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-2 pl-6 md:pl-0">
                        <button
                          type="button"
                          onClick={() => handleVerifyFinding(finding)}
                          disabled={isTriaging}
                          className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                          {isTriaging ? 'Checking...' : 'Verify with AI'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectInSkyline(finding.filePath)}
                          className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--cerulean)] hover:border-[var(--cerulean)] hover:bg-[var(--cerulean-soft)]"
                        >
                          <Box className="h-3 w-3" />
                          Inspect in 3D
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="border-t border-[var(--border)] bg-[var(--surface)]/45 px-4 py-3.5 pl-10">
                        <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                          {finding.explanation}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                          <strong className="font-medium text-[var(--ink-secondary)]">
                            Remediation:
                          </strong>{' '}
                          {finding.remediation}
                        </p>

                        <pre className="skyline-scroll mt-3 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                          {finding.snippet}
                        </pre>

                        {triageText !== undefined && (
                          <div className="mt-3 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3">
                            <div className="mb-1 text-[11px] font-semibold text-[var(--accent)]">
                              AI Triage · {preset.shortLabel}
                            </div>
                            <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--ink)]">
                              {triageText || 'Analyzing snippet...'}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Honest Coverage & Limitations */}
        <footer className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/60 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
            <Info className="h-3.5 w-3.5 text-[var(--cerulean)]" />
            Coverage & limitations
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {report.risk.limitations.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </footer>
      </div>
    </main>
  );
}
