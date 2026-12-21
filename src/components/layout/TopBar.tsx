import { useRef, useState } from 'react';
import {
  Box,
  Cpu,
  FolderOpen,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  ChevronDown,
  Loader2,
} from 'lucide-react';
import { AI_PROVIDER_PRESETS, type AIProviderConfig } from '../../core/aiAdapter';
import type { ThemeMode } from '../skyline/SkylineScene';

export type ActiveView = 'skyline' | 'scanner';

interface TopBarProps {
  activeView: ActiveView;
  onViewChange: (view: ActiveView) => void;
  repoInput: string;
  onRepoInputChange: (val: string) => void;
  onLoadGitHub: (target: string) => void;
  onLoadLocalFiles: (files: FileList) => void;
  loading: boolean;
  aiConfig: AIProviderConfig;
  onOpenAI: () => void;
  onOpenSearch: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  repoLabel: string;
}

const SAMPLE_REPOS = [
  { label: 'pulse-kit (demo)', value: '__demo__' },
  { label: 'emilkowalski/sonner', value: 'emilkowalski/sonner' },
  { label: 'pmndrs/zustand', value: 'pmndrs/zustand' },
  { label: 'sindresorhus/ky', value: 'sindresorhus/ky' },
];

export function TopBar({
  activeView,
  onViewChange,
  repoInput,
  onRepoInputChange,
  onLoadGitHub,
  onLoadLocalFiles,
  loading,
  aiConfig,
  onOpenAI,
  onOpenSearch,
  theme,
  onToggleTheme,
  repoLabel,
}: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [samplesOpen, setSamplesOpen] = useState(false);

  const preset = AI_PROVIDER_PRESETS[aiConfig.presetId];
  const aiBadgeText = aiConfig.enabled
    ? aiConfig.authMode === 'oauth'
      ? `${aiConfig.presetId === 'openai' ? 'ChatGPT' : preset.shortLabel} · signed in`
      : preset.category === 'local'
        ? `${preset.shortLabel} · local`
        : `${preset.shortLabel} · key`
    : 'No AI';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim() || loading) return;
    onLoadGitHub(repoInput.trim());
  };

  return (
    <header className="fixed inset-x-0 top-0 z-30 flex h-[56px] items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)] px-3 backdrop-blur-md md:px-4">
      {/* Brand mark */}
      <div className="flex shrink-0 items-center gap-2.5">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect x="2" y="13" width="4" height="8" rx="1" fill="var(--cerulean)" />
          <rect x="7.5" y="6" width="4.5" height="15" rx="1" fill="var(--ink)" />
          <rect x="13.5" y="3" width="4.5" height="18" rx="1" fill="var(--accent)" />
          <rect x="19" y="10" width="3" height="11" rx="1" fill="var(--ink-muted)" />
        </svg>
        <div className="flex items-baseline gap-1.5">
          <span className="text-sm font-bold tracking-tight text-[var(--ink)]">
            Code Skyline
          </span>
          <span className="hidden rounded border border-[var(--border-strong)] px-1 py-0.2 font-mono text-[9px] font-medium uppercase tracking-wider text-[var(--ink-muted)] sm:inline">
            beta
          </span>
        </div>
      </div>

      {/* Center: Repo loader + samples */}
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
        <form
          onSubmit={handleSubmit}
          className="flex w-full max-w-md items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 focus-within:border-[var(--accent)]"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={repoInput}
            onChange={(e) => onRepoInputChange(e.target.value)}
            placeholder={repoLabel || 'owner/repo or GitHub URL...'}
            aria-label="GitHub repository URL or owner/repo"
            className="w-full min-w-0 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !repoInput.trim()}
            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-ink)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Load'}
          </button>
        </form>

        {/* Local folder picker */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          webkitdirectory=""
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onLoadLocalFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={loading}
          title="Open local folder offline"
          className="btn-press hidden h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] lg:inline-flex"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Local
        </button>

        {/* Sample repos menu */}
        <div className="relative hidden sm:block">
          <button
            type="button"
            onClick={() => setSamplesOpen((o) => !o)}
            className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
          >
            Samples
            <ChevronDown className="h-3 w-3" />
          </button>
          {samplesOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setSamplesOpen(false)}
              />
              <div className="hud-surface animate-panel-in absolute right-0 top-10 z-50 w-52 rounded-lg p-1">
                {SAMPLE_REPOS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => {
                      setSamplesOpen(false);
                      onLoadGitHub(s.value);
                    }}
                    className="btn-press flex w-full items-center rounded-md px-2.5 py-1.5 text-left font-mono text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Right: View switch + AI + search + theme */}
      <div className="flex shrink-0 items-center gap-1.5">
        <nav
          aria-label="Workspace view"
          className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => onViewChange('skyline')}
            className={`btn-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
              activeView === 'skyline'
                ? 'bg-[var(--panel-solid)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Skyline 3D</span>
          </button>
          <button
            type="button"
            onClick={() => onViewChange('scanner')}
            className={`btn-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
              activeView === 'scanner'
                ? 'bg-[var(--panel-solid)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Quick Scanner</span>
          </button>
        </nav>

        <button
          type="button"
          onClick={onOpenSearch}
          title="Quick jump (Ctrl+K or /)"
          className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] xl:hidden"
        >
          <Search className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenAI}
          className={`btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${
            aiConfig.enabled
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
          }`}
        >
          <Cpu className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{aiBadgeText}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dusk' ? 'Switch to Day theme' : 'Switch to Dusk theme'}
          aria-label={theme === 'dusk' ? 'Switch to Day theme' : 'Switch to Dusk theme'}
          className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
        >
          {theme === 'dusk' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </div>
    </header>
  );
}
