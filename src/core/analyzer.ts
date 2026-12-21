import { buildCityLayout, LANGUAGE_COLORS } from './cityLayout';
import { scanRepositorySecurity } from './securityScanner';
import type {
  CoverageStats,
  DependencyEdge,
  FileRole,
  LanguageStat,
  RawFileInput,
  RepoFile,
  RepoMetadata,
  RepoReport,
} from './types';

export function detectLanguage(path: string): string {
  const lower = path.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'Dockerfile';
  if (base === 'makefile') return 'Shell';
  if (lower.endsWith('.tsx')) return 'TSX';
  if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.cts')) return 'TypeScript';
  if (lower.endsWith('.jsx')) return 'JSX';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'JavaScript';
  if (lower.endsWith('.py')) return 'Python';
  if (lower.endsWith('.rs')) return 'Rust';
  if (lower.endsWith('.go')) return 'Go';
  if (lower.endsWith('.css') || lower.endsWith('.scss') || lower.endsWith('.less')) return 'CSS';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'HTML';
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) return 'JSON';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'YAML';
  if (lower.endsWith('.toml')) return 'TOML';
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return 'Markdown';
  if (lower.endsWith('.sh') || lower.endsWith('.bash') || lower.endsWith('.ps1')) return 'Shell';
  if (lower.endsWith('.sql')) return 'SQL';
  return 'Other';
}

export function detectRole(path: string, language: string): FileRole {
  const lower = path.toLowerCase();
  if (/(^|\/)(__tests__|tests?|spec)\//i.test(lower) || /\.(test|spec)\.[a-z0-9]+$/i.test(lower)) {
    return 'test';
  }
  if (/(^|\/)(scripts?|bin)\//i.test(lower) || language === 'Shell') {
    return 'script';
  }
  if (language === 'Markdown' || /(^|\/)docs?\//i.test(lower)) {
    return 'docs';
  }
  if (
    language === 'JSON' ||
    language === 'YAML' ||
    language === 'TOML' ||
    language === 'Dockerfile' ||
    /(^|\/)\.github\//i.test(lower) ||
    /(config|vite\.config|tsconfig|package\.json|cargo\.toml|pyproject\.toml)/i.test(lower)
  ) {
    return 'config';
  }
  if (/(^|\/)(api|server|routes?|clients?|services?)\//i.test(lower)) {
    return 'api';
  }
  if (
    language === 'TSX' ||
    language === 'JSX' ||
    language === 'CSS' ||
    language === 'HTML' ||
    /(^|\/)(components?|ui|pages?|views?|styles?)\//i.test(lower)
  ) {
    return 'ui';
  }
  if (/(png|jpg|jpeg|webp|svg|ico|woff2?|ttf|mp4|gif)$/i.test(lower)) {
    return 'asset';
  }
  return 'logic';
}

export function deriveDistrict(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length <= 1) return 'root';
  if (parts[0] === '.github' && parts.length >= 2) return '.github/workflows';
  if ((parts[0] === 'src' || parts[0] === 'app' || parts[0] === 'packages') && parts.length >= 3) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0]!;
}

export function estimateComplexity(content: string | undefined, lines: number): number {
  if (!content) {
    return Math.max(1, Math.round(lines * 0.08));
  }
  const matches = content.match(
    /\b(if|else\s+if|for|while|switch|case|catch|function|def|fn|class|struct|impl|export)\b|=>|\?\?|&&|\|\|/g
  );
  return Math.max(1, 1 + (matches?.length ?? 0));
}

function normalizePath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

function resolveRelativeImport(
  fromPath: string,
  specifier: string,
  pathSet: Set<string>
): string | null {
  if (!specifier.startsWith('.')) return null;
  const dirParts = fromPath.split('/');
  dirParts.pop();
  const base = normalizePath(`${dirParts.join('/')}/${specifier}`);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    `${base}.py`,
    `${base}.rs`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
    `${base}/index.jsx`,
    `${base}/__init__.py`,
    `${base}/mod.rs`,
  ];
  for (const c of candidates) {
    if (pathSet.has(c)) return c;
  }
  return null;
}

export function extractImports(file: RepoFile, pathSet: Set<string>): string[] {
  if (!file.content) return [];
  const targets = new Set<string>();

  // JS/TS imports & exports
  const jsRe = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = jsRe.exec(file.content)) !== null) {
    const spec = m[1] ?? m[2];
    if (!spec) continue;
    const resolved = resolveRelativeImport(file.path, spec, pathSet);
    if (resolved && resolved !== file.path) targets.add(resolved);
  }

  // Python relative imports
  if (file.language === 'Python') {
    const pyRe = /^\s*from\s+(\.+)([a-zA-Z0-9_.]*)\s+import/gm;
    while ((m = pyRe.exec(file.content)) !== null) {
      const dots = m[1]!.length;
      const mod = (m[2] ?? '').replace(/\./g, '/');
      const prefix = dots === 1 ? './' : '../'.repeat(dots - 1);
      const resolved = resolveRelativeImport(file.path, `${prefix}${mod}`, pathSet);
      if (resolved && resolved !== file.path) targets.add(resolved);
    }
  }

  // Rust crate:: imports
  if (file.language === 'Rust') {
    const rsRe = /^\s*use\s+crate::([a-zA-Z0-9_]+(?:(?:::[a-zA-Z0-9_]+)*))/gm;
    while ((m = rsRe.exec(file.content)) !== null) {
      const modPath = m[1]!.split('::')[0]!;
      const guess = `src/${modPath}.rs`;
      if (pathSet.has(guess) && guess !== file.path) targets.add(guess);
    }
  }

  return [...targets];
}

export function analyzeRepository(
  metadata: RepoMetadata,
  rawFiles: RawFileInput[],
  partialCoverage?: Partial<CoverageStats>
): RepoReport {
  const files: RepoFile[] = [];
  let skippedBinaryFiles = partialCoverage?.skippedBinaryFiles ?? 0;

  for (const raw of rawFiles) {
    const cleanPath = raw.path.replace(/^\/+/, '').replace(/\\/g, '/');
    if (raw.isBinary) {
      skippedBinaryFiles++;
      continue;
    }

    const name = cleanPath.split('/').pop() ?? cleanPath;
    const dirParts = cleanPath.split('/');
    dirParts.pop();
    const directory = dirParts.join('/');
    const dotIdx = name.lastIndexOf('.');
    const extension = dotIdx > 0 ? name.slice(dotIdx).toLowerCase() : '';
    const language = detectLanguage(cleanPath);
    const role = detectRole(cleanPath, language);
    const district = deriveDistrict(cleanPath);

    const content = raw.content;
    const sizeBytes = raw.sizeBytes ?? (content ? content.length : 0);
    const lines = content
      ? content.split(/\r?\n/).length
      : Math.max(8, Math.round(sizeBytes / 38));
    const complexity = estimateComplexity(content, lines);

    files.push({
      path: cleanPath,
      name,
      directory,
      district,
      extension,
      language,
      role,
      sizeBytes,
      lines,
      complexity,
      content,
      deepScanned: Boolean(raw.deepScanned ?? content !== undefined),
      imports: [],
      importedBy: [],
      commitHeat: Math.max(0, Math.min(1, raw.commitHeat ?? 0.25)),
      riskScore: 0,
      findingsCount: 0,
    });
  }

  // Build dependency graph
  const pathSet = new Set(files.map((f) => f.path));
  const byPath = new Map(files.map((f) => [f.path, f]));
  const edges: DependencyEdge[] = [];
  const edgeKeys = new Set<string>();

  for (const file of files) {
    const imports = extractImports(file, pathSet);
    file.imports = imports;
    for (const targetPath of imports) {
      const target = byPath.get(targetPath);
      if (!target) continue;
      if (!target.importedBy.includes(file.path)) {
        target.importedBy.push(file.path);
      }
      const key = `${file.path}->${targetPath}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push({
          from: file.path,
          to: targetPath,
          kind: file.role === 'config' || target.role === 'config' ? 'config' : 'import',
        });
      }
    }
  }

  const deepScannedFiles = files.filter((f) => f.deepScanned).length;
  const coverage: CoverageStats = {
    totalFiles: files.length,
    deepScannedFiles,
    skippedBinaryFiles,
    skippedLargeFiles: partialCoverage?.skippedLargeFiles ?? 0,
    skippedRateLimitFiles: partialCoverage?.skippedRateLimitFiles ?? 0,
    gitHistoryAvailable: partialCoverage?.gitHistoryAvailable ?? false,
    executableBinaries: partialCoverage?.executableBinaries ?? [],
  };

  // Run deterministic security scan
  const { findings, risk } = scanRepositorySecurity(files, coverage, metadata);

  // Build city layout
  const city = buildCityLayout(files);

  // Compute language stats
  const langTotals = new Map<string, { files: number; lines: number }>();
  let totalLines = 0;
  for (const f of files) {
    totalLines += f.lines;
    const entry = langTotals.get(f.language) ?? { files: 0, lines: 0 };
    entry.files += 1;
    entry.lines += f.lines;
    langTotals.set(f.language, entry);
  }

  const languages: LanguageStat[] = [...langTotals.entries()]
    .map(([language, stat]) => ({
      language,
      files: stat.files,
      lines: stat.lines,
      percentage: totalLines > 0 ? Math.round((stat.lines / totalLines) * 1000) / 10 : 0,
      color: LANGUAGE_COLORS[language] ?? LANGUAGE_COLORS.Other!,
    }))
    .sort((a, b) => b.lines - a.lines);

  return {
    id: `${metadata.source}:${metadata.owner}/${metadata.name}:${metadata.defaultBranch}`,
    metadata,
    files,
    edges,
    findings,
    coverage,
    risk,
    city,
    languages,
    totalLines,
  };
}
