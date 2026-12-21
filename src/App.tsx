import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { buildDemoRepo } from './core/demoRepo';
import { fetchGitHubRepository } from './core/githubFetcher';
import { analyzeFileList } from './core/localFetcher';
import { loadAIConfig, saveAIConfig } from './core/aiStorage';
import { AI_PROVIDER_PRESETS, type AIProviderConfig } from './core/aiAdapter';
import { handleOAuthCallbackFromUrl } from './core/cloudAuth';
import type { FetchProgress, RepoReport } from './core/types';
import { TopBar, type ActiveView } from './components/layout/TopBar';
import { CommandPalette } from './components/layout/CommandPalette';
import { SkylineScene, type SkylineMode, type ThemeMode } from './components/skyline/SkylineScene';
import { SkylineHUD } from './components/skyline/SkylineHUD';
import { BuildingInspector } from './components/inspector/BuildingInspector';
import { QuickScannerView } from './components/scanner/QuickScannerView';
import { AISettingsDrawer } from './components/ai/AISettingsDrawer';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dusk';
  const saved = window.localStorage.getItem('code-skyline:theme');
  return saved === 'day' ? 'day' : 'dusk';
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [report, setReport] = useState<RepoReport>(() => buildDemoRepo());
  const [activeView, setActiveView] = useState<ActiveView>('skyline');
  const [skylineMode, setSkylineMode] = useState<SkylineMode>('architecture');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [flyRequest, setFlyRequest] = useState<{ path: string; nonce: number } | null>(null);
  const [resetNonce, setResetNonce] = useState(0);

  const [repoInput, setRepoInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<FetchProgress | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const [aiConfig, setAiConfig] = useState<AIProviderConfig>(() => loadAIConfig());
  const [aiOpen, setAiOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scannerFilter, setScannerFilter] = useState('');

  // Apply theme attribute to root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('code-skyline:theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const handleAIConfigChange = useCallback((next: AIProviderConfig) => {
    setAiConfig(next);
    saveAIConfig(next);
  }, []);

  // Handle OAuth 2.0 PKCE callback redirect on initial mount
  useEffect(() => {
    let active = true;
    handleOAuthCallbackFromUrl().then(({ session, error }) => {
      if (!active) return;
      if (error) {
        toast.error(error);
        return;
      }
      if (session) {
        const preset = AI_PROVIDER_PRESETS[session.provider];
        setAiConfig((prev) => {
          const next: AIProviderConfig = {
            ...prev,
            enabled: true,
            presetId: session.provider,
            authMode: 'oauth',
            oauthAccountLabel: session.accountLabel,
            baseUrl: preset.defaultBaseUrl,
            model: preset.defaultModel,
            useLocalProxy: false,
          };
          saveAIConfig(next);
          return next;
        });
        setAiOpen(true);
        toast.success(`Signed in with ${session.accountLabel ?? preset.shortLabel}.`);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const filesByPath = useMemo(
    () => new Map(report.files.map((f) => [f.path, f])),
    [report.files]
  );

  const selectedFile = selectedPath ? filesByPath.get(selectedPath) ?? null : null;
  const hoveredFile = hoveredPath ? filesByPath.get(hoveredPath) ?? null : null;

  const selectedFileFindings = useMemo(() => {
    if (!selectedPath) return [];
    return report.findings.filter((f) => f.filePath === selectedPath);
  }, [report.findings, selectedPath]);

  const flyToFile = useCallback((filePath: string) => {
    setSelectedPath(filePath);
    setActiveView('skyline');
    setFlyRequest((prev) => ({ path: filePath, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleLoadGitHub = useCallback(async (target: string) => {
    if (target === '__demo__') {
      const demo = buildDemoRepo();
      setReport(demo);
      setSelectedPath(null);
      setHoveredPath(null);
      setFocusMode(false);
      setScannerFilter('');
      setRepoInput('');
      setResetNonce((n) => n + 1);
      toast.success('Loaded bundled demo repo (pulse-kit).');
      return;
    }

    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setLoading(true);
    setProgress({ stage: 'metadata', message: `Connecting to GitHub for ${target}...` });
    try {
      const loaded = await fetchGitHubRepository(target, {
        signal: controller.signal,
        onProgress: setProgress,
      });
      setReport(loaded);
      setSelectedPath(null);
      setHoveredPath(null);
      setFocusMode(false);
      setScannerFilter('');
      setResetNonce((n) => n + 1);
      toast.success(
        `Scanned ${loaded.metadata.owner}/${loaded.metadata.name} (${loaded.coverage.deepScannedFiles}/${loaded.coverage.totalFiles} deep-scanned).`
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        toast.error(err instanceof Error ? err.message : 'Failed to load repository.');
      }
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }, []);

  const handleLoadLocalFiles = useCallback(async (files: FileList) => {
    setLoading(true);
    setProgress({ stage: 'contents', message: 'Reading local folder offline...' });
    try {
      const loaded = await analyzeFileList(files, setProgress);
      setReport(loaded);
      setSelectedPath(null);
      setHoveredPath(null);
      setFocusMode(false);
      setScannerFilter('');
      setResetNonce((n) => n + 1);
      toast.success(`Scanned local folder "${loaded.metadata.name}" (${loaded.files.length} files).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to read local directory.');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }, []);

  // Global keyboard shortcuts (instant state changes, zero animation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
        else if (aiOpen) setAiOpen(false);
        else if (selectedPath) setSelectedPath(null);
        return;
      }

      if (typing) return;

      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '1') {
        setActiveView('skyline');
      } else if (e.key === '2') {
        setActiveView('scanner');
      } else if (e.key.toLowerCase() === 'x') {
        setSkylineMode((m) => (m === 'architecture' ? 'xray' : 'architecture'));
      } else if (e.key.toLowerCase() === 'r') {
        setResetNonce((n) => n + 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, aiOpen, selectedPath]);

  const progressRatio =
    progress?.total && progress.current !== undefined
      ? Math.min(1, progress.current / Math.max(1, progress.total))
      : 0.35;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[var(--ground)] text-[var(--ink)]">
      <TopBar
        activeView={activeView}
        onViewChange={setActiveView}
        repoInput={repoInput}
        onRepoInputChange={setRepoInput}
        onLoadGitHub={handleLoadGitHub}
        onLoadLocalFiles={handleLoadLocalFiles}
        loading={loading}
        aiConfig={aiConfig}
        onOpenAI={() => setAiOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dusk' ? 'day' : 'dusk'))}
        repoLabel={`${report.metadata.owner}/${report.metadata.name}`}
      />

      {/* Slim loading progress bar under top bar */}
      {loading && progress && (
        <div className="fixed inset-x-0 top-[56px] z-40">
          <div className="h-[2px] w-full bg-[var(--surface)]">
            <div
              className="progress-strip h-full bg-[var(--accent)]"
              style={{ transform: `scaleX(${Math.max(0.08, progressRatio)})` }}
            />
          </div>
          <div className="hud-surface mx-auto mt-2 w-fit rounded-full px-3.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)]">
            {progress.message}
          </div>
        </div>
      )}

      {/* Main workspace view */}
      {activeView === 'skyline' ? (
        <main className="h-screen w-screen pt-[56px]">
          <SkylineScene
            city={report.city}
            filesByPath={filesByPath}
            mode={skylineMode}
            theme={theme}
            selectedPath={selectedPath}
            hoveredPath={hoveredPath}
            focusMode={focusMode}
            flyRequest={flyRequest}
            resetNonce={resetNonce}
            onSelect={setSelectedPath}
            onHover={setHoveredPath}
          />
          <SkylineHUD
            mode={skylineMode}
            onModeChange={setSkylineMode}
            focusMode={focusMode}
            onToggleFocus={() => setFocusMode((f) => !f)}
            hasSelection={selectedPath !== null}
            onResetCamera={() => setResetNonce((n) => n + 1)}
            hoveredFile={hoveredFile}
            topLanguages={report.languages}
            riskCounts={report.risk.counts}
            onOpenScanner={() => setActiveView('scanner')}
          />
          <BuildingInspector
            file={selectedFile}
            findings={selectedFileFindings}
            repoName={`${report.metadata.owner}/${report.metadata.name}`}
            aiConfig={aiConfig}
            onClose={() => setSelectedPath(null)}
            onNavigateToFile={flyToFile}
            onOpenAI={() => setAiOpen(true)}
            onOpenScannerForFile={(filePath) => {
              setScannerFilter(filePath);
              setActiveView('scanner');
            }}
          />
        </main>
      ) : (
        <QuickScannerView
          key={`${report.id}:${scannerFilter}`}
          report={report}
          aiConfig={aiConfig}
          initialFilter={scannerFilter}
          onInspectInSkyline={(filePath) => {
            setSkylineMode('xray');
            flyToFile(filePath);
          }}
          onOpenAI={() => setAiOpen(true)}
        />
      )}

      {/* Universal AI Engine Settings Drawer */}
      <AISettingsDrawer
        open={aiOpen}
        config={aiConfig}
        onChange={handleAIConfigChange}
        onClose={() => setAiOpen(false)}
      />

      {/* Instant keyboard command palette */}
      <CommandPalette
        open={searchOpen}
        report={report}
        onClose={() => setSearchOpen(false)}
        onSelectFile={flyToFile}
      />

      <Toaster
        position="bottom-center"
        theme={theme === 'dusk' ? 'dark' : 'light'}
        richColors
      />
    </div>
  );
}
