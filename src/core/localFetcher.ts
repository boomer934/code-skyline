import { analyzeRepository } from './analyzer';
import type { FetchProgress, RawFileInput, RepoReport } from './types';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  '.cache',
]);

const BINARY_EXT_RE =
  /\.(png|jpe?g|gif|webp|ico|svg|bmp|woff2?|ttf|eot|otf|mp3|wav|mp4|webm|zip|tar|gz|7z|pdf|exe|dll|so|dylib|msi|scr|vbs|hta|jar|com|pif|bin|wasm|gguf|basalt|safetensors|pt|onnx|sqlite3?|db)$/i;

const EXECUTABLE_EXT_RE = /\.(exe|dll|so|dylib|msi|scr|vbs|hta|jar|com|pif)$/i;

export async function analyzeFileList(
  fileList: FileList | File[],
  onProgress?: (p: FetchProgress) => void
): Promise<RepoReport> {
  const files = Array.from(fileList);
  const firstRel = (files[0] as File & { webkitRelativePath?: string })?.webkitRelativePath ?? '';
  const rootName = firstRel.split('/')[0] || 'local-repo';

  const rawFiles: RawFileInput[] = [];
  let skippedBinaryFiles = 0;
  let skippedLargeFiles = 0;
  const executableBinaries: string[] = [];

  const filtered = files.filter((file) => {
    const rel = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
      .replace(/\\/g, '/');
    const parts = rel.split('/');
    return !parts.some((p) => IGNORED_DIRS.has(p));
  });

  const cap = Math.min(filtered.length, 260);
  onProgress?.({ stage: 'contents', message: `Reading ${cap} local files...`, current: 0, total: cap });

  for (let i = 0; i < cap; i++) {
    const file = filtered[i]!;
    const relRaw =
      ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(
        /\\/g,
        '/'
      );
    const parts = relRaw.split('/');
    const cleanPath = parts.length > 1 ? parts.slice(1).join('/') : relRaw;

    if (EXECUTABLE_EXT_RE.test(cleanPath)) {
      executableBinaries.push(cleanPath);
      skippedBinaryFiles++;
      continue;
    }
    if (BINARY_EXT_RE.test(cleanPath)) {
      skippedBinaryFiles++;
      continue;
    }

    if (file.size > 220_000) {
      skippedLargeFiles++;
      rawFiles.push({ path: cleanPath, sizeBytes: file.size, deepScanned: false, commitHeat: 0.35 });
      continue;
    }

    try {
      const text = await file.text();
      if (text.includes('\u0000')) {
        skippedBinaryFiles++;
        continue;
      }
      const ageDays = (Date.now() - file.lastModified) / (1000 * 60 * 60 * 24);
      const heat = Math.max(0.1, Math.min(1, 1 - ageDays / 180));
      rawFiles.push({
        path: cleanPath,
        sizeBytes: file.size,
        content: text,
        deepScanned: true,
        commitHeat: heat,
      });
    } catch {
      rawFiles.push({ path: cleanPath, sizeBytes: file.size, deepScanned: false, commitHeat: 0.25 });
    }

    if (i % 15 === 0) {
      onProgress?.({
        stage: 'contents',
        message: `Reading local files (${i + 1}/${cap})...`,
        current: i + 1,
        total: cap,
      });
    }
  }

  onProgress?.({ stage: 'analyzing', message: 'Building skyline and security report...' });
  const report = analyzeRepository(
    {
      owner: 'local',
      name: rootName,
      source: 'local',
      defaultBranch: 'working-tree',
      description: `Local directory scanned offline (${rawFiles.length} files).`,
      fetchedAt: new Date().toISOString(),
    },
    rawFiles,
    {
      skippedBinaryFiles,
      skippedLargeFiles,
      gitHistoryAvailable: true,
      executableBinaries,
    }
  );
  onProgress?.({ stage: 'done', message: `Loaded ${report.files.length} local files.` });
  return report;
}
