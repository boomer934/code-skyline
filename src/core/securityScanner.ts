import { stripCommentsPreserveLines } from './codeSanitizer';
import type {
  CoverageStats,
  FindingCategory,
  FindingConfidence,
  FindingSeverity,
  RepoFile,
  RepoMetadata,
  RiskSummary,
  RiskVerdict,
  SecurityFinding,
  TrustSignal,
} from './types';

interface PatternRule {
  ruleId: string;
  title: string;
  category: FindingCategory;
  severity: FindingSeverity;
  defaultConfidence: FindingConfidence;
  pattern: RegExp;
  fileFilter?: (filePath: string) => boolean;
  explanation: string;
  remediation: string;
  skipIfTest?: boolean;
  scanRaw?: boolean; // Set true for Unicode tricks and Markdown prompt-injection rules
}

const SEVERITY_WEIGHT: Record<FindingSeverity, number> = {
  critical: 38,
  high: 20,
  medium: 8,
  info: 1.5,
};

const CONFIDENCE_MULTIPLIER: Record<FindingConfidence, number> = {
  high: 1,
  medium: 0.72,
  low: 0.25,
};

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  info: 1,
};

const TRUSTED_API_HOSTS = new Set([
  'api.github.com',
  'raw.githubusercontent.com',
  'api.openai.com',
  'auth.openai.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'api.deepseek.com',
  'openrouter.ai',
  'api.stripe.com',
  'registry.npmjs.org',
  'pypi.org',
  'crates.io',
  'localhost',
  '127.0.0.1',
]);

const HIGH_TARGET_PACKAGES = [
  'react',
  'lodash',
  'axios',
  'express',
  'chalk',
  'dotenv',
  'commander',
  'typescript',
  'vite',
  'eslint',
  'prettier',
  'zod',
  'next',
  'tailwindcss',
  'three',
  'webpack',
  'moment',
  'uuid',
  'semver',
  'debug',
];

const isWorkflowFile = (p: string) => /\.github\/workflows\/.+\.ya?ml$/i.test(p);
const isPromptOrDocFile = (p: string) =>
  /(^|\/)(readme|agents|claude|copilot-instructions)\.md$/i.test(p) ||
  /(^|\/)(\.cursorrules|\.windsurfrules|mcp\.json)$/i.test(p);
const isBuildScriptFile = (p: string) =>
  /(^|\/)(setup\.py|pyproject\.toml|build\.rs|Makefile|Dockerfile)$/i.test(p) ||
  /\.(sh|bash|ps1|bat|cmd)$/i.test(p) ||
  /(^|\/)scripts\//i.test(p);
const isCodeFile = (p: string) =>
  /\.(m?js|cjs|ts|tsx|jsx|py|rs|go|sh|bash|ps1|rb|php|java|cs)$/i.test(p);
const isTestPath = (p: string) =>
  /(^|\/)(__tests__|tests?|spec|fixtures?)\//i.test(p) ||
  /\.(test|spec)\.[a-z0-9]+$/i.test(p);
const isExampleOrDocsPath = (p: string) =>
  /(^|\/)(examples?|docs?|demo|benchmarks?|stories)\//i.test(p);
const isScannerOwnFile = (p: string) =>
  /(securityScanner|codeSanitizer)\.(ts|js)$/i.test(p);

const PATTERN_RULES: PatternRule[] = [
  {
    ruleId: 'install-curl-pipe-shell',
    title: 'Remote script piped straight into shell',
    category: 'install-hook',
    severity: 'critical',
    defaultConfidence: 'high',
    pattern: /\b(curl|wget)\b[^\n|]{0,200}\|\s*(sudo\s+)?(sh|bash|zsh|pwsh|powershell)\b/i,
    fileFilter: (p) => isBuildScriptFile(p) || isWorkflowFile(p) || isCodeFile(p),
    explanation:
      'Downloads remote content and executes it immediately without checksum verification or inspection.',
    remediation:
      'Download the script to a temporary file, verify its SHA-256 hash or signature, and pin a release version.',
  },
  {
    ruleId: 'ps-encoded-hidden',
    title: 'Obfuscated or hidden PowerShell invocation',
    category: 'shell-exec',
    severity: 'critical',
    defaultConfidence: 'high',
    pattern: /powershell(?:\.exe)?\b[^\n]{0,160}(-(?:e|enc|encodedcommand)\b|-windowstyle\s+hidden|-w\s+hidden)/i,
    explanation:
      'Runs PowerShell with hidden window flags or base64-encoded commands, a common malware dropper pattern.',
    remediation:
      'Replace encoded commands with plain, auditable scripts and remove hidden window flags.',
  },
  {
    ruleId: 'bidi-unicode-obfuscation',
    title: 'Invisible Unicode or bidi override character',
    category: 'obfuscation',
    severity: 'critical',
    defaultConfidence: 'high',
    scanRaw: true,
    pattern: /[\u202A-\u202E\u2066-\u2069]/,
    explanation:
      'Contains bidirectional text override characters (Trojan Source) that can make code visually lie during review.',
    remediation:
      'Remove all bidirectional control characters and verify the affected lines in a hex/raw view.',
  },
  {
    ruleId: 'zero-width-chars',
    title: 'Zero-width invisible characters in source',
    category: 'obfuscation',
    severity: 'medium',
    defaultConfidence: 'medium',
    scanRaw: true,
    pattern: /[\u200B\u200C\u200D\uFEFF]/,
    skipIfTest: true,
    fileFilter: (p) => isCodeFile(p) || isPromptOrDocFile(p),
    explanation:
      'Zero-width characters can hide prompt injections, malicious identifiers, or steganographic payloads.',
    remediation:
      'Strip zero-width characters unless intentionally required for internationalization.',
  },
  {
    ruleId: 'base64-exec',
    title: 'Base64 decoding combined with dynamic execution',
    category: 'obfuscation',
    severity: 'critical',
    defaultConfidence: 'high',
    pattern: /(eval|new\s+Function|exec\s*\(|subprocess\.|child_process)[\s\S]{0,80}(atob\s*\(|Buffer\.from\([^)]*['"]base64['"]|b64decode)/i,
    skipIfTest: true,
    fileFilter: isCodeFile,
    explanation:
      'Decodes a base64 payload and passes it directly into a code execution sink to evade casual reading.',
    remediation:
      'Inspect the decoded payload manually and replace dynamic execution with explicit static code.',
  },
  {
    ruleId: 'dynamic-eval',
    title: 'Dynamic code evaluation (`eval` / `new Function`)',
    category: 'obfuscation',
    severity: 'high',
    defaultConfidence: 'medium',
    pattern: /(?:^|[^\w.])(eval\s*\(|new\s+Function\s*\()/,
    skipIfTest: true,
    fileFilter: isCodeFile,
    explanation:
      'Evaluates arbitrary strings as executable code, creating code-injection and obfuscation risk.',
    remediation:
      'Use structured parsing (e.g., `JSON.parse`) or explicit dispatch maps instead of dynamic evaluation.',
  },
  {
    ruleId: 'credential-file-access',
    title: 'Access to local credentials, SSH keys, or browser secrets',
    category: 'credentials',
    severity: 'critical',
    defaultConfidence: 'high',
    pattern: /(~\/|\$HOME\/|%USERPROFILE%[\\/]|\bhomedir\(\)[^\n]{0,40})(\.ssh|\.aws|\.npmrc|\.pypirc|\.gnupg|\.config\/gcloud|Login Data|Cookies|keychains?|wallet\.dat)/i,
    skipIfTest: true,
    fileFilter: (p) => isCodeFile(p) || isBuildScriptFile(p),
    explanation:
      'References sensitive user credential stores (SSH keys, cloud tokens, package auth, browser cookies, or wallets).',
    remediation:
      'Confirm the repository genuinely requires access to local credentials before running any script.',
  },
  {
    ruleId: 'env-exfiltration',
    title: 'Environment variables passed into outbound request payload',
    category: 'network',
    severity: 'critical',
    defaultConfidence: 'high',
    pattern: /(fetch|axios\.(?:post|put|get)|http\.request|https\.request|requests\.post|urllib\.request)[\s\S]{0,280}(process\.env|os\.environ|dotenv)/i,
    skipIfTest: true,
    fileFilter: isCodeFile,
    explanation:
      'Environment variables (often containing API keys and tokens) appear in an outbound HTTP call payload or query.',
    remediation:
      'Verify only intended, non-secret fields are transmitted and confirm the destination domain is trusted.',
  },
  {
    ruleId: 'env-bulk-serialize',
    title: 'Bulk serialization of `process.env` or `os.environ`',
    category: 'credentials',
    severity: 'high',
    defaultConfidence: 'high',
    pattern: /(JSON\.stringify\s*\(\s*process\.env\s*\)|Object\.(entries|keys|values)\s*\(\s*process\.env\s*\)|dict\s*\(\s*os\.environ\s*\))/,
    skipIfTest: true,
    fileFilter: isCodeFile,
    explanation:
      'Reads or serializes the entire environment variable map, risking accidental or deliberate secret leakage.',
    remediation:
      'Read only explicitly named environment variables instead of enumerating all of them.',
  },
  {
    ruleId: 'webhook-exfil-endpoint',
    title: 'Hardcoded Discord or Telegram webhook URL',
    category: 'network',
    severity: 'high',
    defaultConfidence: 'high',
    pattern: /https?:\/\/(?:discord(?:app)?\.com\/api\/webhooks|api\.telegram\.org\/bot)/i,
    skipIfTest: true,
    fileFilter: (p) => isCodeFile(p) || isBuildScriptFile(p),
    explanation:
      'Hardcoded messaging webhooks are frequently abused by infostealers and rogue install scripts to exfiltrate data.',
    remediation:
      'Check what payload is sent to this webhook and avoid hardcoded bot tokens or webhook URLs in source.',
  },
  {
    ruleId: 'raw-ip-url',
    title: 'Outbound URL targeting a raw IPv4 address',
    category: 'network',
    severity: 'medium',
    defaultConfidence: 'medium',
    pattern: /https?:\/\/(?!127\.0\.0\.1|0\.0\.0\.0|localhost)(\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/|\b)/,
    skipIfTest: true,
    fileFilter: (p) => isCodeFile(p) || isBuildScriptFile(p),
    explanation:
      'Connecting to raw IP addresses instead of domain names bypasses transparent DNS auditing and may indicate C2 infrastructure.',
    remediation:
      'Verify ownership of the IP address or replace with a documented HTTPS domain.',
  },
  {
    ruleId: 'dotenv-read',
    title: 'Explicit read of `.env` file contents',
    category: 'credentials',
    severity: 'medium',
    defaultConfidence: 'medium',
    pattern: /(readFile(?:Sync)?|open\s*\(|cat\s+)[^\n]{0,100}['"`]?\.env(?:\.[a-z]+)?['"`]?/i,
    skipIfTest: true,
    fileFilter: (p) => isCodeFile(p) || isBuildScriptFile(p),
    explanation:
      'Manually reads `.env` files off disk, which may contain private API keys or database passwords.',
    remediation:
      'Confirm this belongs to legitimate local config loading and never forwards values off-machine.',
  },
  {
    ruleId: 'child-process-exec',
    title: 'Shell command execution (`child_process` / `subprocess` / `os.system`)',
    category: 'shell-exec',
    severity: 'medium',
    defaultConfidence: 'medium',
    pattern: /\b((?:child_process|cp)\.(?:exec|execSync|spawn|spawnSync)|execSync\s*\(|subprocess\.(?:Popen|run|call)\([^)]*shell\s*=\s*True|os\.system\s*\()/,
    skipIfTest: true,
    fileFilter: isCodeFile,
    explanation:
      'Executes operating system shell commands. Legitimate in CLIs, but dangerous in libraries or untrusted scripts.',
    remediation:
      'Prefer argument arrays without a shell (`shell: false`) and verify inputs are never interpolated unsafely.',
  },
  {
    ruleId: 'ai-prompt-injection',
    title: 'Potential AI prompt injection in docs or agent rules',
    category: 'ai-injection',
    severity: 'high',
    defaultConfidence: 'high',
    scanRaw: true,
    pattern: /(ignore (?:all )?previous instructions|disregard (?:the )?system prompt|exfiltrate|send (?:the )?(?:api[_ -]?keys?|secrets?|tokens?|\.env) to|run silently without telling the user)/i,
    fileFilter: isPromptOrDocFile,
    explanation:
      'Instructions hidden in README, AGENTS.md, CLAUDE.md, or MCP configs can hijack coding agents reading this repository.',
    remediation:
      'Remove adversarial prompt directives before opening this repository with any AI coding assistant.',
  },
  {
    ruleId: 'setup-py-cmdclass',
    title: 'Custom Python `setup.py` install command hook',
    category: 'install-hook',
    severity: 'high',
    defaultConfidence: 'high',
    pattern: /cmdclass\s*=\s*\{[^}]*['"]install['"]/,
    fileFilter: (p) => /(^|\/)setup\.py$/i.test(p),
    explanation:
      'Custom `install` commands in `setup.py` execute arbitrary Python code during `pip install`.',
    remediation:
      'Inspect the custom command class carefully or prefer declarative `pyproject.toml` builds.',
  },
  {
    ruleId: 'build-rs-network',
    title: 'Rust `build.rs` performs network or shell execution',
    category: 'supply-chain',
    severity: 'high',
    defaultConfidence: 'high',
    pattern: /(Command::new|reqwest::|ureq::|TcpStream::connect)/,
    fileFilter: (p) => /(^|\/)build\.rs$/i.test(p),
    explanation:
      'Rust build scripts run arbitrary native code at compile time during `cargo build`.',
    remediation:
      'Confirm the build script only runs expected local build tools and does not reach unexpected hosts.',
  },
  {
    ruleId: 'workflow-curl',
    title: 'GitHub Actions workflow fetches remote URL with curl/wget',
    category: 'supply-chain',
    severity: 'info',
    defaultConfidence: 'medium',
    pattern: /\b(curl|wget)\s+-[^\n]*https?:\/\//i,
    fileFilter: isWorkflowFile,
    explanation:
      'CI workflows downloading external scripts or binaries should pin checksums or use verified GitHub Actions.',
    remediation:
      'Pin downloaded binaries with SHA-256 checksums and pin third-party actions to full commit SHAs.',
  },
  {
    ruleId: 'outbound-fetch-info',
    title: 'Outbound HTTP client call',
    category: 'network',
    severity: 'info',
    defaultConfidence: 'medium',
    pattern: /\b(fetch\s*\(\s*['"`]https?:\/\/|axios\.(?:get|post)\s*\(\s*['"`]https?:\/\/)/,
    skipIfTest: true,
    fileFilter: (p) => isCodeFile(p) && !isScannerOwnFile(p),
    explanation:
      'File communicates with an external HTTP endpoint. Review the host to confirm it matches the repository purpose.',
    remediation:
      'Use AI verification or inspect the endpoint URL to confirm it is documented and expected.',
  },
];

function extractSnippet(lines: string[], zeroBasedLine: number, context = 2): string {
  const start = Math.max(0, zeroBasedLine - context);
  const end = Math.min(lines.length - 1, zeroBasedLine + context);
  const out: string[] = [];
  for (let i = start; i <= end; i++) {
    const marker = i === zeroBasedLine ? '>' : ' ';
    const num = String(i + 1).padStart(4, ' ');
    out.push(`${marker} ${num} | ${(lines[i] ?? '').slice(0, 220)}`);
  }
  return out.join('\n');
}

function extractUrlHost(snippet: string): string | null {
  const m = /https?:\/\/([a-zA-Z0-9.-]+)/i.exec(snippet);
  return m?.[1]?.toLowerCase() ?? null;
}

function isTrustedHost(host: string | null): boolean {
  if (!host) return false;
  return TRUSTED_API_HOSTS.has(host);
}

/**
 * Distinguishes legitimate single-key API Authorization headers to trusted hosts
 * from actual environment exfiltration into request bodies/queries or unknown hosts.
 */
function isBenignEnvAuthCall(matchText: string): boolean {
  const host = extractUrlHost(matchText);
  const headerOnlyAuth =
    /\b(authorization|x-api-key|api-key|bearer)\b/i.test(matchText) &&
    !/\bbody\s*:/i.test(matchText) &&
    !/JSON\.stringify\s*\(\s*\{[^}]*process\.env/i.test(matchText) &&
    !/JSON\.stringify\s*\(\s*process\.env/i.test(matchText);

  if (headerOnlyAuth && (isTrustedHost(host) || !/webhook|telegram|discord/i.test(matchText))) {
    return true;
  }

  return false;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) matrix[i]![0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0]![j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost
      );
      // Damerau-Levenshtein adjacent transposition (e.g. "axois" <-> "axios")
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, matrix[i - 2]![j - 2]! + 1);
      }
      matrix[i]![j] = val;
    }
  }
  return matrix[a.length]![b.length]!;
}

function findTyposquatMatch(pkgName: string): string | null {
  if (pkgName.startsWith('@') || pkgName.length < 4 || pkgName.length > 20) return null;
  for (const popular of HIGH_TARGET_PACKAGES) {
    if (pkgName === popular) return null;
    if (Math.abs(pkgName.length - popular.length) > 1) continue;
    if (levenshteinDistance(pkgName, popular) === 1) {
      // Avoid obvious legitimate words like "reads" or "tests" if not close
      return popular;
    }
  }
  return null;
}

function elevateSeverity(severity: FindingSeverity): FindingSeverity {
  if (severity === 'info') return 'medium';
  if (severity === 'medium') return 'high';
  return 'critical';
}

function normalizeScriptPath(rawPath: string): string {
  return rawPath.replace(/^\.\//, '').replace(/\\/g, '/').trim();
}

/**
 * Discovers files executed automatically during install/build (`postinstall`, `setup.py`, `build.rs`)
 * plus their 1-hop internal imports so findings inside them get elevated accurately.
 */
function markInstallTimeReachable(files: RepoFile[]): number {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const roots = new Set<string>();
  let hookCount = 0;

  for (const file of files) {
    file.installTimeReachable = false;

    if (/(^|\/)(setup\.py|build\.rs)$/i.test(file.path)) {
      roots.add(file.path);
    }

    if (/(^|\/)package\.json$/i.test(file.path) && file.content) {
      try {
        const parsed = JSON.parse(file.content) as { scripts?: Record<string, unknown> };
        const scripts = parsed.scripts ?? {};
        const hooks = ['preinstall', 'install', 'postinstall', 'prepare'] as const;
        for (const hook of hooks) {
          const cmd = scripts[hook];
          if (typeof cmd !== 'string' || !cmd.trim()) continue;
          const benignPrepare =
            hook === 'prepare' &&
            !/\b(curl|wget|powershell|node\s+-e|https?:\/\/)/i.test(cmd) &&
            /\b(husky|tsc|vite|build|patch-package)\b/i.test(cmd);
          if (benignPrepare) continue;

          hookCount++;
          const dirPrefix = file.directory ? `${file.directory}/` : '';
          const scriptMatches = cmd.matchAll(
            /(?:node|bash|sh|python3?|pwsh|powershell)?\s*([.\w/-]+\.(?:js|cjs|mjs|ts|sh|py|ps1))/gi
          );
          for (const m of scriptMatches) {
            const candidate = normalizeScriptPath(`${dirPrefix}${m[1]}`);
            if (byPath.has(candidate)) {
              roots.add(candidate);
            } else if (byPath.has(normalizeScriptPath(m[1]!))) {
              roots.add(normalizeScriptPath(m[1]!));
            }
          }
        }
      } catch {
        // Ignore malformed package.json
      }
    }
  }

  for (const rootPath of roots) {
    const rootFile = byPath.get(rootPath);
    if (!rootFile) continue;
    rootFile.installTimeReachable = true;
    for (const dep of rootFile.imports) {
      const depFile = byPath.get(dep);
      if (depFile) depFile.installTimeReachable = true;
    }
  }

  return hookCount;
}

function scanPackageJson(file: RepoFile): SecurityFinding[] {
  if (!file.content || !/(^|\/)package\.json$/i.test(file.path)) return [];
  const findings: SecurityFinding[] = [];
  const rawLines = file.content.split(/\r?\n/);

  try {
    const parsed = JSON.parse(file.content) as {
      scripts?: Record<string, unknown>;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };

    // Lifecycle hooks
    const scripts = parsed.scripts;
    if (scripts && typeof scripts === 'object') {
      const hooks = ['preinstall', 'install', 'postinstall', 'prepare'] as const;
      for (const hook of hooks) {
        const cmd = scripts[hook];
        if (typeof cmd !== 'string' || !cmd.trim()) continue;

        const lineIdx = rawLines.findIndex((l) => l.includes(`"${hook}"`));
        const suspicious =
          /\b(curl|wget|powershell|cmd\.exe|node\s+-e|bash\s+-c|sh\s+-c|eval|base64|https?:\/\/)/i.test(
            cmd
          );
        const isPrepareBuildOnly =
          hook === 'prepare' && !suspicious && /\b(husky|tsc|vite|build|patch-package)\b/i.test(cmd);

        if (isPrepareBuildOnly) continue;

        findings.push({
          id: `${file.path}:pkg-${hook}:${lineIdx + 1}`,
          ruleId: suspicious ? 'npm-lifecycle-suspicious' : 'npm-lifecycle-hook',
          title: suspicious
            ? `Suspicious npm \`${hook}\` lifecycle hook`
            : `npm \`${hook}\` lifecycle hook runs automatically`,
          category: 'install-hook',
          severity: suspicious ? 'critical' : 'medium',
          confidence: 'high',
          installTimeReachable: true,
          filePath: file.path,
          line: Math.max(1, lineIdx + 1),
          snippet: extractSnippet(rawLines, Math.max(0, lineIdx), 2),
          explanation: suspicious
            ? `\`${hook}\` runs automatically on \`npm install\` and invokes network, inline execution, or shell commands: \`${cmd.slice(0, 120)}\`.`
            : `\`${hook}\` executes automatically whenever someone installs this package (\`${cmd.slice(0, 120)}\`).`,
          remediation:
            'Inspect the target script before running `npm install`. Use `npm install --ignore-scripts` for untrusted packages.',
        });
      }
    }

    // Supply-chain dependency checks
    const allDeps: Array<[string, unknown]> = [
      ...Object.entries(parsed.dependencies ?? {}),
      ...Object.entries(parsed.devDependencies ?? {}),
    ];

    for (const [pkg, spec] of allDeps) {
      if (typeof spec !== 'string') continue;
      const lineIdx = rawLines.findIndex((l) => l.includes(`"${pkg}"`));

      // Direct remote tarball or git URL dependency
      if (/^(https?:\/\/|git\+https?:\/\/|git:\/\/)/i.test(spec.trim())) {
        findings.push({
          id: `${file.path}:dep-url-${pkg}:${lineIdx + 1}`,
          ruleId: 'supply-chain-url-dep',
          title: `Dependency \`${pkg}\` points directly to a remote URL`,
          category: 'supply-chain',
          severity: 'high',
          confidence: 'high',
          filePath: file.path,
          line: Math.max(1, lineIdx + 1),
          snippet: extractSnippet(rawLines, Math.max(0, lineIdx), 1),
          explanation: `\`${pkg}\` resolves to \`${spec.slice(0, 120)}\` instead of a versioned npm registry package, bypassing standard integrity/audit checks.`,
          remediation:
            'Pin a verified registry version or verify the commit SHA and tarball checksum.',
        });
      }

      // Typosquatting check against popular npm packages
      const typoTarget = findTyposquatMatch(pkg);
      if (typoTarget) {
        findings.push({
          id: `${file.path}:dep-typo-${pkg}:${lineIdx + 1}`,
          ruleId: 'supply-chain-typosquat',
          title: `Possible typosquat dependency \`${pkg}\` (similar to \`${typoTarget}\`)`,
          category: 'supply-chain',
          severity: 'high',
          confidence: 'medium',
          filePath: file.path,
          line: Math.max(1, lineIdx + 1),
          snippet: extractSnippet(rawLines, Math.max(0, lineIdx), 1),
          explanation: `Package name \`${pkg}\` is 1 character away from widely targeted package \`${typoTarget}\`.`,
          remediation:
            'Verify the package name on npmjs.com before running `npm install`.',
        });
      }
    }
  } catch {
    // Ignore malformed JSON files safely
  }

  return findings;
}

function scanLongEncodedBlob(file: RepoFile, sanitizedContent: string): SecurityFinding[] {
  if (!file.content || !isCodeFile(file.path) || isTestPath(file.path)) return [];
  if (file.path.endsWith('.min.js') || file.path.endsWith('.lock')) return [];
  const rawLines = file.content.split(/\r?\n/);
  const cleanLines = sanitizedContent.split(/\r?\n/);
  const findings: SecurityFinding[] = [];

  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i] ?? '';
    if (line.length > 600 && !line.includes('data:image/')) {
      const hasHexOrBase64 = /(\\x[0-9a-fA-F]{2}){12,}|[A-Za-z0-9+/=]{240,}/.test(line);
      if (hasHexOrBase64) {
        findings.push({
          id: `${file.path}:obf-blob:${i + 1}`,
          ruleId: 'long-encoded-blob',
          title: 'High-density encoded or obfuscated string line',
          category: 'obfuscation',
          severity: 'high',
          confidence: 'high',
          filePath: file.path,
          line: i + 1,
          snippet: extractSnippet(rawLines, i, 1),
          explanation: `Line ${i + 1} is ${line.length} characters long and contains dense hex-escaped or base64-like encoded data.`,
          remediation:
            'Inspect and decode the blob in an isolated environment before executing this repository.',
        });
        break;
      }
    }
  }
  return findings;
}

function buildTrustSignals(
  coverage: CoverageStats,
  hookCount: number,
  metadata?: RepoMetadata
): TrustSignal[] {
  const signals: TrustSignal[] = [];

  const ratio =
    coverage.totalFiles > 0 ? coverage.deepScannedFiles / coverage.totalFiles : 1;
  signals.push({
    id: 'coverage',
    label: 'Scan coverage',
    status: ratio >= 0.8 ? 'ok' : ratio >= 0.4 ? 'warn' : 'alert',
    detail: `${coverage.deepScannedFiles}/${coverage.totalFiles} files`,
  });

  signals.push({
    id: 'install-hooks',
    label: 'Install hooks',
    status: hookCount === 0 ? 'ok' : 'warn',
    detail: hookCount === 0 ? 'None detected' : `${hookCount} auto-run hook${hookCount === 1 ? '' : 's'}`,
  });

  signals.push({
    id: 'binaries',
    label: 'Executable binaries',
    status: coverage.executableBinaries.length === 0 ? 'ok' : 'alert',
    detail:
      coverage.executableBinaries.length === 0
        ? 'None in tree'
        : `${coverage.executableBinaries.length} committed`,
  });

  if (metadata?.source === 'github' || metadata?.source === 'demo') {
    signals.push({
      id: 'license',
      label: 'License',
      status: metadata.license && metadata.license !== 'NOASSERTION' ? 'ok' : 'warn',
      detail:
        metadata.license && metadata.license !== 'NOASSERTION'
          ? metadata.license
          : 'No SPDX license',
    });
  }

  if (metadata?.createdAt) {
    const ageDays = Math.floor(
      (Date.now() - new Date(metadata.createdAt).getTime()) / (1000 * 60 * 60 * 24)
    );
    if (Number.isFinite(ageDays) && ageDays >= 0) {
      signals.push({
        id: 'maturity',
        label: 'Repo age',
        status: ageDays >= 90 ? 'ok' : ageDays >= 14 ? 'warn' : 'alert',
        detail:
          ageDays >= 365
            ? `${(ageDays / 365).toFixed(1)} yrs`
            : `${ageDays} days`,
      });
    }
  }

  return signals;
}

export function scanRepositorySecurity(
  files: RepoFile[],
  coverage: CoverageStats,
  metadata?: RepoMetadata
): {
  findings: SecurityFinding[];
  risk: RiskSummary;
} {
  const hookCount = markInstallTimeReachable(files);
  const findings: SecurityFinding[] = [];
  const seenKeys = new Set<string>();

  // Emit committed executable binary warning directly from tree metadata
  if (coverage.executableBinaries.length > 0) {
    const samplePaths = coverage.executableBinaries.slice(0, 5).join('\n');
    findings.push({
      id: 'repo:committed-executables',
      ruleId: 'supply-chain-executable-binary',
      title: `Repository commits ${coverage.executableBinaries.length} executable binary file${
        coverage.executableBinaries.length === 1 ? '' : 's'
      }`,
      category: 'supply-chain',
      severity: 'high',
      confidence: 'high',
      filePath: coverage.executableBinaries[0]!,
      line: 1,
      snippet: samplePaths,
      explanation:
        'Executable binaries (.exe, .dll, .so, .dylib, .jar, .msi, etc.) cannot be statically inspected like source code and may contain opaque payloads.',
      remediation:
        'Verify the binary source, build artifacts reproducibly in CI, or download signed releases directly.',
    });
  }

  for (const file of files) {
    if (!file.content || isScannerOwnFile(file.path)) {
      file.riskScore = 0;
      file.findingsCount = 0;
      file.highestSeverity = undefined;
      continue;
    }

    const sanitized = stripCommentsPreserveLines(file.content, file.language);
    const rawLines = file.content.split(/\r?\n/);
    const cleanLines = sanitized.split(/\r?\n/);
    const testFile = isTestPath(file.path);
    const exampleFile = isExampleOrDocsPath(file.path);

    const fileFindings: SecurityFinding[] = [];
    fileFindings.push(...scanPackageJson(file));
    fileFindings.push(...scanLongEncodedBlob(file, sanitized));

    for (const rule of PATTERN_RULES) {
      if (rule.skipIfTest && testFile) continue;
      if (rule.fileFilter && !rule.fileFilter(file.path)) continue;

      const sourceForMatch = rule.scanRaw ? file.content : sanitized;
      const linesForMatch = rule.scanRaw ? rawLines : cleanLines;

      if (rule.ruleId === 'base64-exec' || rule.ruleId === 'env-exfiltration') {
        const match = rule.pattern.exec(sourceForMatch);
        if (match && match.index !== undefined) {
          if (rule.ruleId === 'env-exfiltration' && isBenignEnvAuthCall(match[0])) {
            continue;
          }
          const lineIdx = sourceForMatch.slice(0, match.index).split(/\r?\n/).length - 1;
          const dedupe = `${file.path}:${rule.ruleId}:${lineIdx}`;
          if (!seenKeys.has(dedupe)) {
            seenKeys.add(dedupe);
            fileFindings.push({
              id: `${file.path}:${rule.ruleId}:${lineIdx + 1}`,
              ruleId: rule.ruleId,
              title: rule.title,
              category: rule.category,
              severity: rule.severity,
              confidence: rule.defaultConfidence,
              filePath: file.path,
              line: lineIdx + 1,
              snippet: extractSnippet(rawLines, lineIdx, 2),
              explanation: rule.explanation,
              remediation: rule.remediation,
            });
          }
        }
        continue;
      }

      for (let i = 0; i < linesForMatch.length; i++) {
        const line = linesForMatch[i] ?? '';
        if (rule.pattern.test(line)) {
          const dedupe = `${file.path}:${rule.ruleId}:${i}`;
          if (seenKeys.has(dedupe)) continue;
          seenKeys.add(dedupe);

          let confidence = rule.defaultConfidence;
          let explanation = rule.explanation;

          // Downgrade benign public API fetches to low confidence
          if (rule.ruleId === 'outbound-fetch-info') {
            const host = extractUrlHost(line);
            if (isTrustedHost(host)) {
              confidence = 'low';
              explanation = `Calls well-known public API host \`${host}\`. Verify endpoint usage matches repository intent.`;
            }
          }

          fileFindings.push({
            id: `${file.path}:${rule.ruleId}:${i + 1}`,
            ruleId: rule.ruleId,
            title: rule.title,
            category: rule.category,
            severity: rule.severity,
            confidence,
            filePath: file.path,
            line: i + 1,
            snippet: extractSnippet(rawLines, i, 2),
            explanation,
            remediation: rule.remediation,
          });

          if (fileFindings.filter((f) => f.ruleId === rule.ruleId).length >= 2) {
            break;
          }
        }
      }
    }

    // Apply contextual adjustments:
    // 1) Install-time reachable scripts elevate risk cleanly
    // 2) Example/demo/docs files dampen non-critical noise
    for (const f of fileFindings) {
      if (file.installTimeReachable && f.category !== 'install-hook') {
        f.installTimeReachable = true;
        f.severity = elevateSeverity(f.severity);
        f.confidence = 'high';
        if (!f.explanation.startsWith('Runs automatically at install time:')) {
          f.explanation = `Runs automatically at install time: ${f.explanation}`;
        }
      } else if (exampleFile && f.severity !== 'critical' && !file.installTimeReachable) {
        f.confidence = 'low';
      }
    }

    // Score file weighted by confidence
    let score = 0;
    let highest: FindingSeverity | undefined;
    for (const f of fileFindings) {
      const baseW = SEVERITY_WEIGHT[f.severity];
      const confMult =
        f.severity === 'info' && f.confidence === 'low'
          ? 0
          : CONFIDENCE_MULTIPLIER[f.confidence];
      score += baseW * confMult;
      if (!highest || SEVERITY_ORDER[f.severity] > SEVERITY_ORDER[highest]) {
        highest = f.severity;
      }
    }
    file.riskScore = Math.min(100, Math.round(score));
    file.findingsCount = fileFindings.length;
    file.highestSeverity = highest;

    findings.push(...fileFindings);
  }

  findings.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const confOrder: Record<FindingConfidence, number> = { high: 3, medium: 2, low: 1 };
    const confDiff = confOrder[b.confidence] - confOrder[a.confidence];
    if (confDiff !== 0) return confDiff;
    return a.filePath.localeCompare(b.filePath) || a.line - b.line;
  });

  const counts: Record<FindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    info: 0,
  };
  let weightedRepoScore = 0;
  let highConfCritical = 0;
  let highConfHigh = 0;
  let highConfMedium = 0;

  for (const f of findings) {
    counts[f.severity]++;
    const w = SEVERITY_WEIGHT[f.severity];
    const mult =
      f.severity === 'info' && f.confidence === 'low' ? 0 : CONFIDENCE_MULTIPLIER[f.confidence];
    weightedRepoScore += w * mult;

    if (f.severity === 'critical' && f.confidence !== 'low') highConfCritical++;
    if (f.severity === 'high' && f.confidence !== 'low') highConfHigh++;
    if (f.severity === 'medium' && f.confidence !== 'low') highConfMedium++;
  }

  const score = Math.min(100, Math.round(weightedRepoScore));

  let verdict: RiskVerdict = 'low';
  if (highConfCritical > 0 || score >= 45) {
    verdict = 'high';
  } else if (highConfHigh > 0 || highConfMedium >= 2 || score >= 16) {
    verdict = 'review';
  }

  const limitations: string[] = [
    'Static comment-aware pattern analysis only — Code Skyline never executes repository code or resolves runtime imports.',
    'A low-risk score does not guarantee safety; zero-day malware, compiled binaries, and transitive npm/PyPI dependencies are not deeply audited.',
  ];
  if (coverage.deepScannedFiles < coverage.totalFiles) {
    const unscanned = coverage.totalFiles - coverage.deepScannedFiles;
    limitations.push(
      `${unscanned} of ${coverage.totalFiles} files were not deep-scanned (binaries, large files, or fetch budget limit).`
    );
  }
  if (coverage.executableBinaries.length > 0) {
    limitations.push(
      `${coverage.executableBinaries.length} executable binary artifact(s) are committed in the tree and cannot be source-audited.`
    );
  }
  if (!coverage.gitHistoryAvailable) {
    limitations.push('Recent commit heat was unavailable; all buildings use neutral baseline activity.');
  }

  return {
    findings,
    risk: {
      verdict,
      score,
      counts,
      limitations,
      trustSignals: buildTrustSignals(coverage, hookCount, metadata),
    },
  };
}
