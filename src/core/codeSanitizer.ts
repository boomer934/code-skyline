const C_STYLE_LANGUAGES = new Set([
  'TypeScript',
  'TSX',
  'JavaScript',
  'JSX',
  'Rust',
  'Go',
  'CSS',
  'JSON',
]);

const HASH_STYLE_LANGUAGES = new Set([
  'Python',
  'Shell',
  'YAML',
  'TOML',
  'Dockerfile',
]);

/**
 * Strips comments (and Python standalone triple-quoted docstrings) while replacing
 * non-newline characters with spaces so original line numbers remain 100% intact.
 * Keeps string literals intact so URLs like `https://...` are never truncated.
 */
export function stripCommentsPreserveLines(content: string, language: string): string {
  if (C_STYLE_LANGUAGES.has(language)) {
    return stripCStyleComments(content);
  }
  if (HASH_STYLE_LANGUAGES.has(language)) {
    return stripHashComments(content, language === 'Python');
  }
  return content;
}

function stripCStyleComments(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  let state: 'code' | 'single' | 'double' | 'template' | 'lineComment' | 'blockComment' = 'code';

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        out += '  ';
        i += 2;
        state = 'lineComment';
        continue;
      }
      if (ch === '/' && next === '*') {
        out += '  ';
        i += 2;
        state = 'blockComment';
        continue;
      }
      if (ch === "'") {
        state = 'single';
        out += ch;
        i++;
        continue;
      }
      if (ch === '"') {
        state = 'double';
        out += ch;
        i++;
        continue;
      }
      if (ch === '`') {
        state = 'template';
        out += ch;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (state === 'lineComment') {
      if (ch === '\n' || ch === '\r') {
        out += ch;
        state = 'code';
      } else {
        out += ' ';
      }
      i++;
      continue;
    }

    if (state === 'blockComment') {
      if (ch === '*' && next === '/') {
        out += '  ';
        i += 2;
        state = 'code';
        continue;
      }
      out += ch === '\n' || ch === '\r' ? ch : ' ';
      i++;
      continue;
    }

    // String states: preserve escapes and content verbatim
    if (ch === '\\' && next !== undefined) {
      out += ch + next;
      i += 2;
      continue;
    }

    out += ch;
    if (
      (state === 'single' && ch === "'") ||
      (state === 'double' && ch === '"') ||
      (state === 'template' && ch === '`')
    ) {
      state = 'code';
    }
    i++;
  }

  return out;
}

function stripHashComments(source: string, isPython: boolean): string {
  let out = '';
  let i = 0;
  const len = source.length;
  let state: 'code' | 'single' | 'double' | 'lineComment' | 'pyTripleSingle' | 'pyTripleDouble' =
    'code';

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];
    const third = source[i + 2];

    if (state === 'code') {
      if (ch === '#') {
        out += ' ';
        i++;
        state = 'lineComment';
        continue;
      }
      if (isPython && ch === '"' && next === '"' && third === '"') {
        // Check if this starts a standalone docstring (only whitespace before it on the line)
        const lastNl = source.lastIndexOf('\n', i - 1);
        const prefix = source.slice(lastNl + 1, i);
        if (/^\s*$/.test(prefix)) {
          out += '   ';
          i += 3;
          state = 'pyTripleDouble';
          continue;
        }
      }
      if (isPython && ch === "'" && next === "'" && third === "'") {
        const lastNl = source.lastIndexOf('\n', i - 1);
        const prefix = source.slice(lastNl + 1, i);
        if (/^\s*$/.test(prefix)) {
          out += '   ';
          i += 3;
          state = 'pyTripleSingle';
          continue;
        }
      }
      if (ch === "'") {
        state = 'single';
        out += ch;
        i++;
        continue;
      }
      if (ch === '"') {
        state = 'double';
        out += ch;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (state === 'lineComment') {
      if (ch === '\n' || ch === '\r') {
        out += ch;
        state = 'code';
      } else {
        out += ' ';
      }
      i++;
      continue;
    }

    if (state === 'pyTripleDouble') {
      if (ch === '"' && next === '"' && third === '"') {
        out += '   ';
        i += 3;
        state = 'code';
        continue;
      }
      out += ch === '\n' || ch === '\r' ? ch : ' ';
      i++;
      continue;
    }

    if (state === 'pyTripleSingle') {
      if (ch === "'" && next === "'" && third === "'") {
        out += '   ';
        i += 3;
        state = 'code';
        continue;
      }
      out += ch === '\n' || ch === '\r' ? ch : ' ';
      i++;
      continue;
    }

    if (ch === '\\' && next !== undefined) {
      out += ch + next;
      i += 2;
      continue;
    }

    out += ch;
    if ((state === 'single' && ch === "'") || (state === 'double' && ch === '"')) {
      state = 'code';
    }
    i++;
  }

  return out;
}
