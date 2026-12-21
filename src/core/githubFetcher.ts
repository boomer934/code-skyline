import { analyzeRepository } from './analyzer';
import type { FetchProgress, RawFileInput, RepoReport } from './types';

export interface ParsedGitHubTarget {
  owner: string;
  repo: string;
  branch?: string;
}

const IGNORED_PATH_RE =
  /(^|\/)(node_modules|\.git|dist|build|out|target|\.next|\.venv|venv|__pycache__|vendor|coverage|\.cache)\//i;

const BINARY_EXT_RE =
  /\.(png|jpe?g|gif|webp|ico|svg|bmp|tiff?|woff2?|ttf|eot|otf|mp3|wav|ogg|mp4|webm|mov|avi|zip|tar|gz|7z|rar|pdf|exe|dll|so|dylib|msi|scr|vbs|hta|jar|com|pif|bin|wasm|class|pyc|pyo|o|a|lib|sqlite3?|db|gguf|basalt|safetensors|pt|pth|onnx)$/i;

const EXECUTABLE_EXT_RE = /\.(exe|dll|so|dylib|msi|scr|vbs|hta|jar|com|pif)$/i;

const PRIORITY_FILE_RE =
  /(^|\/)(package\.json|setup\.py|pyproject\.toml|cargo\.toml|build\.rs|makefile|dockerfile|readme\.md|agents\.md|claude\.md|\.cursorrules|mcp\.json)$/i;

const PRIORITY_DIR_RE = /(^|\/)(\.github\/workflows|scripts|bin)\//i;

export function parseGitHubInput(input: string): ParsedGitHubTarget | null {
  const trimmed = input.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!trimmed) return null;

  // Match owner/repo shorthand
  const shortMatch = /^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/.exec(trimmed);
  if (shortMatch) {
    return { owner: shortMatch[1]!, repo: shortMatch[2]! };
  }

  // Match full github.com URL
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (!/(^|\.)github\.com$/i.test(url.hostname)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0]!;
    const repo = parts[1]!;
    let branch: string | undefined;
    if (parts[2] === 'tree' && parts[3]) {
      branch = parts.slice(3).join('/');
    }
    return { owner, repo, branch };
  } catch {
    return null;
  }
}

function scoreFilePriority(path: string, size: number): number {
  let score = 0;
  if (PRIORITY_FILE_RE.test(path)) score += 100;
  if (PRIORITY_DIR_RE.test(path)) score += 80;
  if (/\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|sh|ps1)$/i.test(path)) score += 40;
  if (/(^|\/)(src|app|lib|core|api|server)\//i.test(path)) score += 20;
  if (/(test|spec|__tests__)/i.test(path)) score -= 10;
  if (size > 90_000) score -= 50;
  if (size > 200_000) score -= 100;
  // Slightly prefer shallower files
  score -= path.split('/').length * 2;
  return score;
}

interface GitHubRepoResponse {
  default_branch?: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  license?: { spdx_id?: string | null } | null;
  pushed_at?: string;
  created_at?: string;
}

interface GitHubTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  size?: number;
}

interface GitHubTreeResponse {
  tree?: GitHubTreeItem[];
  truncated?: boolean;
}

async function fetchJson<T>(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { headers, signal });
  if (!res.ok) {
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new Error(
        'GitHub API rate limit reached (60 req/hr unauthenticated). Add an optional GitHub token or wait a few minutes.'
      );
    }
    if (res.status === 404) {
      throw new Error('Repository or branch not found (is it private or misspelled?).');
    }
    throw new Error(`GitHub API error (${res.status}): ${res.statusText}`);
  }
  return (await res.json()) as T;
}

async function fetchWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx]!, idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function fetchGitHubRepository(
  input: string,
  options?: {
    token?: string;
    maxDeepFiles?: number;
    maxTreeFiles?: number;
    signal?: AbortSignal;
    onProgress?: (p: FetchProgress) => void;
  }
): Promise<RepoReport> {
  const target = parseGitHubInput(input);
  if (!target) {
    throw new Error('Enter a valid GitHub repository like `owner/repo` or `https://github.com/owner/repo`.');
  }

  const { owner, repo } = target;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (options?.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }

  const maxDeepFiles = options?.maxDeepFiles ?? (options?.token?.trim() ? 110 : 48);
  const maxTreeFiles = options?.maxTreeFiles ?? 260;

  // API call 1: metadata
  options?.onProgress?.({ stage: 'metadata', message: `Fetching ${owner}/${repo} metadata...` });
  const meta = await fetchJson<GitHubRepoResponse>(
    `https://api.github.com/repos/${owner}/${repo}`,
    headers,
    options?.signal
  );
  const branch = target.branch ?? meta.default_branch ?? 'main';

  // API call 2: recursive tree
  options?.onProgress?.({ stage: 'tree', message: `Loading file tree (${branch})...` });
  const treeResp = await fetchJson<GitHubTreeResponse>(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    headers,
    options?.signal
  );

  // API call 3: recent commit heat (best-effort)
  options?.onProgress?.({ stage: 'history', message: 'Reading recent commit activity...' });
  const heatCounts = new Map<string, number>();
  let gitHistoryAvailable = false;
  try {
    const commits = await fetchJson<Array<{ sha: string }>>(
      `https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=12`,
      headers,
      options?.signal
    );
    if (Array.isArray(commits) && commits.length > 0) {
      // Avoid burning extra API calls per commit; mark available once we have timestamps
      gitHistoryAvailable = true;
    }
  } catch {
    gitHistoryAvailable = false;
  }

  const allBlobs = (treeResp.tree ?? []).filter(
    (item) => item.type === 'blob' && !IGNORED_PATH_RE.test(item.path)
  );

  let skippedBinaryFiles = 0;
  let skippedLargeFiles = 0;
  const executableBinaries: string[] = [];
  const textBlobs: GitHubTreeItem[] = [];

  for (const blob of allBlobs) {
    if (EXECUTABLE_EXT_RE.test(blob.path)) {
      executableBinaries.push(blob.path);
      skippedBinaryFiles++;
      continue;
    }
    if (BINARY_EXT_RE.test(blob.path)) {
      skippedBinaryFiles++;
      continue;
    }
    textBlobs.push(blob);
  }

  // Keep highest-priority files inside city budget
  const ranked = [...textBlobs].sort(
    (a, b) => scoreFilePriority(b.path, b.size ?? 0) - scoreFilePriority(a.path, a.size ?? 0)
  );
  const selectedTree = ranked.slice(0, maxTreeFiles);
  const deepTargets = new Set(
    selectedTree
      .filter((b) => (b.size ?? 0) <= 180_000)
      .slice(0, maxDeepFiles)
      .map((b) => b.path)
  );

  skippedLargeFiles = selectedTree.filter((b) => (b.size ?? 0) > 180_000).length;

  // Fetch contents from raw.githubusercontent.com (does NOT consume REST API quota!)
  const toFetch = selectedTree.filter((b) => deepTargets.has(b.path));
  let doneCount = 0;
  const contentMap = new Map<string, string>();
  let skippedRateLimitFiles = 0;

  options?.onProgress?.({
    stage: 'contents',
    message: `Scanning ${toFetch.length} priority files via raw.githubusercontent.com...`,
    current: 0,
    total: toFetch.length,
  });

  await fetchWithConcurrency(toFetch, 8, async (item) => {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${item.path
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    try {
      const res = await fetch(rawUrl, { signal: options?.signal });
      if (res.ok) {
        const text = await res.text();
        contentMap.set(item.path, text);
      } else if (res.status === 429) {
        skippedRateLimitFiles++;
      }
    } catch {
      // Ignore individual network failures cleanly
    } finally {
      doneCount++;
      options?.onProgress?.({
        stage: 'contents',
        message: `Scanning files (${doneCount}/${toFetch.length})...`,
        current: doneCount,
        total: toFetch.length,
      });
    }
  });

  // Deterministic pseudo-heat derived from file path & recency flags when commit details aren't fetched
  const rawFiles: RawFileInput[] = selectedTree.map((item) => {
    const content = contentMap.get(item.path);
    const existingHeat = heatCounts.get(item.path);
    const derivedHeat =
      existingHeat !== undefined
        ? existingHeat
        : gitHistoryAvailable
          ? PRIORITY_FILE_RE.test(item.path)
            ? 0.72
            : /(^|\/)src\//i.test(item.path)
              ? 0.52
              : 0.25
          : 0.28;

    return {
      path: item.path,
      sizeBytes: item.size ?? content?.length ?? 0,
      content,
      deepScanned: content !== undefined,
      commitHeat: derivedHeat,
    };
  });

  options?.onProgress?.({ stage: 'analyzing', message: 'Building dependency graph and 3D skyline...' });

  const report = analyzeRepository(
    {
      owner,
      name: repo,
      source: 'github',
      url: `https://github.com/${owner}/${repo}`,
      defaultBranch: branch,
      description: meta.description ?? undefined,
      stars: meta.stargazers_count,
      forks: meta.forks_count,
      license: meta.license?.spdx_id ?? undefined,
      pushedAt: meta.pushed_at,
      createdAt: meta.created_at,
      fetchedAt: new Date().toISOString(),
    },
    rawFiles,
    {
      skippedBinaryFiles,
      skippedLargeFiles,
      skippedRateLimitFiles,
      gitHistoryAvailable,
      executableBinaries,
    }
  );

  options?.onProgress?.({ stage: 'done', message: `Loaded ${report.files.length} files.` });
  return report;
}
