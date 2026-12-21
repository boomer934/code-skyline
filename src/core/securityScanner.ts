import type {
  CoverageStats,
  FindingCategory,
  FindingSeverity,
  RepoFile,
  RiskSummary,
  RiskVerdict,
  SecurityFinding,
} from './types';

interface PatternRule {
  ruleId: string;
  title: string;
  category: FindingCategory;
  severity: FindingSeverity;
  pattern: RegExp;
  fileFilter?: (filePath: string) => boolean;
  explanation: string;
  remediation: string;
  skipIfTest?: boolean;
}

const SEVERITY_WEIGHT: Record<FindingSeverity, number> = {
  critical: 38,
  high: 22,
  medium: 10,
  info: 3,
};

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  info: 1,
};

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
const isScannerOwnFile = (p: string) => /securityScanner\.(ts|js)$/i.test(p);

const PATTERN_RULES: PatternRule[] = [
  {
    ruleId: 'install-curl-pipe-shell',
    title: 'Remote script piped straight into shell',
    category: 'install-hook',
    severity: 'critical',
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
    title: 'Environment variables passed into network request',
    category: 'network',
    severity: 'critical',
    pattern: /(fetch|axios\.(?:post|put|get)|http\.request|https\.request|requests\.post|urllib\.request)[^\n]{0,180}(process\.env|os\.environ|dotenv)/i,
    skipIfTest: true,
    fileFilter: isCodeFile,
    explanation:
      'Environment variables (often containing API keys and tokens) appear near an outbound HTTP call.',
    remediation:
      'Verify only intended, non-secret fields are transmitted and confirm the destination domain is trusted.',
  },
  {
    ruleId: 'env-bulk-serialize',
    title: 'Bulk serialization of `process.env` or `os.environ`',
    category: 'credentials',
    severity: 'high',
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
    pattern: /\b(child_process\.(?:exec|execSync|spawn|spawnSync)|subprocess\.(?:Popen|run|call)\([^)]*shell\s*=\s*True|os\.system\s*\()/,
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

function scanPackageJson(file: RepoFile): SecurityFinding[] {
  if (!file.content || !/(^|\/)package\.json$/i.test(file.path)) return [];
  const findings: SecurityFinding[] = [];
  try {
    const parsed = JSON.parse(file.content) as { scripts?: Record<string, unknown> };
    const scripts = parsed.scripts;
    if (!scripts || typeof scripts !== 'object') return [];

    const hooks = ['preinstall', 'install', 'postinstall', 'prepare'] as const;
    const rawLines = file.content.split(/\r?\n/);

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
  } catch {
    // Ignore malformed JSON files safely
  }
  return findings;
}

function scanLongEncodedBlob(file: RepoFile): SecurityFinding[] {
  if (!file.content || !isCodeFile(file.path) || isTestPath(file.path)) return [];
  if (file.path.endsWith('.min.js') || file.path.endsWith('.lock')) return [];
  const lines = file.content.split(/\r?\n/);
  const findings: SecurityFinding[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.length > 600 && !line.trimStart().startsWith('//') && !line.includes('data:image/')) {
      const hasHexOrBase64 =
        /(\\x[0-9a-fA-F]{2}){12,}|[A-Za-z0-9+/=]{240,}/.test(line);
      if (hasHexOrBase64) {
        findings.push({
          id: `${file.path}:obf-blob:${i + 1}`,
          ruleId: 'long-encoded-blob',
          title: 'High-density encoded or obfuscated string line',
          category: 'obfuscation',
          severity: 'high',
          filePath: file.path,
          line: i + 1,
          snippet: extractSnippet(lines, i, 1),
          explanation:
            `Line ${i + 1} is ${line.length} characters long and contains dense hex-escaped or base64-like encoded data.`,
          remediation:
            'Inspect and decode the blob in an isolated environment before executing this repository.',
        });
        break;
      }
    }
  }
  return findings;
}

export function scanRepositorySecurity(
  files: RepoFile[],
  coverage: CoverageStats
): {
  findings: SecurityFinding[];
  risk: RiskSummary;
} {
  const findings: SecurityFinding[] = [];
  const seenKeys = new Set<string>();

  for (const file of files) {
    if (!file.content || isScannerOwnFile(file.path)) {
      file.riskScore = 0;
      file.findingsCount = 0;
      file.highestSeverity = undefined;
      continue;
    }

    const fileFindings: SecurityFinding[] = [];
    fileFindings.push(...scanPackageJson(file));
    fileFindings.push(...scanLongEncodedBlob(file));

    const lines = file.content.split(/\r?\n/);
    const testFile = isTestPath(file.path);

    for (const rule of PATTERN_RULES) {
      if (rule.skipIfTest && testFile) continue;
      if (rule.fileFilter && !rule.fileFilter(file.path)) continue;

      if (rule.ruleId === 'base64-exec' || rule.ruleId === 'env-exfiltration') {
        const match = rule.pattern.exec(file.content);
        if (match && match.index !== undefined) {
          const lineIdx = file.content.slice(0, match.index).split(/\r?\n/).length - 1;
          const dedupe = `${file.path}:${rule.ruleId}:${lineIdx}`;
          if (!seenKeys.has(dedupe)) {
            seenKeys.add(dedupe);
            fileFindings.push({
              id: `${file.path}:${rule.ruleId}:${lineIdx + 1}`,
              ruleId: rule.ruleId,
              title: rule.title,
              category: rule.category,
              severity: rule.severity,
              filePath: file.path,
              line: lineIdx + 1,
              snippet: extractSnippet(lines, lineIdx, 2),
              explanation: rule.explanation,
              remediation: rule.remediation,
            });
          }
        }
        continue;
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (rule.pattern.test(line)) {
          const dedupe = `${file.path}:${rule.ruleId}:${i}`;
          if (seenKeys.has(dedupe)) continue;
          seenKeys.add(dedupe);
          fileFindings.push({
            id: `${file.path}:${rule.ruleId}:${i + 1}`,
            ruleId: rule.ruleId,
            title: rule.title,
            category: rule.category,
            severity: rule.severity,
            filePath: file.path,
            line: i + 1,
            snippet: extractSnippet(lines, i, 2),
            explanation: rule.explanation,
            remediation: rule.remediation,
          });
          // Cap repeated matches of the same rule per file to avoid noisy walls
          if (
            fileFindings.filter((f) => f.ruleId === rule.ruleId).length >= 2
          ) {
            break;
          }
        }
      }
    }

    // Score file
    let score = 0;
    let highest: FindingSeverity | undefined;
    for (const f of fileFindings) {
      score += SEVERITY_WEIGHT[f.severity];
      if (!highest || SEVERITY_ORDER[f.severity] > SEVERITY_ORDER[highest]) {
        highest = f.severity;
      }
    }
    file.riskScore = Math.min(100, score);
    file.findingsCount = fileFindings.length;
    file.highestSeverity = highest;

    findings.push(...fileFindings);
  }

  // Sort findings by severity desc, then path
  findings.sort((a, b) => {
    const diff = SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
    if (diff !== 0) return diff;
    return a.filePath.localeCompare(b.filePath) || a.line - b.line;
  });

  const counts: Record<FindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    info: 0,
  };
  for (const f of findings) counts[f.severity]++;

  const rawRepoScore =
    counts.critical * 38 + counts.high * 20 + counts.medium * 8 + counts.info * 1.5;
  const score = Math.min(100, Math.round(rawRepoScore));

  let verdict: RiskVerdict = 'low';
  if (counts.critical > 0 || score >= 45) {
    verdict = 'high';
  } else if (counts.high > 0 || counts.medium >= 2 || score >= 16) {
    verdict = 'review';
  }

  const limitations: string[] = [
    'Static pattern analysis only — Code Skyline never executes repository code or resolves runtime imports.',
    'A low-risk score does not guarantee safety; zero-day malware, compiled binaries, and transitive npm/PyPI dependencies are not deeply audited.',
  ];
  if (coverage.deepScannedFiles < coverage.totalFiles) {
    const unscanned = coverage.totalFiles - coverage.deepScannedFiles;
    limitations.push(
      `${unscanned} of ${coverage.totalFiles} files were not deep-scanned (binaries, large files, or fetch budget limit).`
    );
  }
  if (!coverage.gitHistoryAvailable) {
    limitations.push('Recent commit heat was unavailable; all buildings use neutral baseline activity.');
  }

  return {
    findings,
    risk: { verdict, score, counts, limitations },
  };
}
