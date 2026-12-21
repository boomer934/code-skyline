import { describe, expect, it } from 'vitest';
import { analyzeRepository, deriveDistrict, detectLanguage } from '../analyzer';
import { buildDemoRepo } from '../demoRepo';
import { parseGitHubInput } from '../githubFetcher';

describe('analyzer & city layout', () => {
  it('detects languages and districts cleanly', () => {
    expect(detectLanguage('src/core/engine.ts')).toBe('TypeScript');
    expect(detectLanguage('src/ui/App.tsx')).toBe('TSX');
    expect(detectLanguage('scripts/setup.py')).toBe('Python');
    expect(detectLanguage('Dockerfile')).toBe('Dockerfile');
    expect(deriveDistrict('src/core/engine.ts')).toBe('src/core');
    expect(deriveDistrict('.github/workflows/ci.yml')).toBe('.github/workflows');
    expect(deriveDistrict('README.md')).toBe('root');
  });

  it('parses GitHub URLs and shorthand formats', () => {
    expect(parseGitHubInput('emilkowalski/sonner')).toEqual({
      owner: 'emilkowalski',
      repo: 'sonner',
    });
    expect(parseGitHubInput('https://github.com/facebook/react/tree/main/packages')).toEqual({
      owner: 'facebook',
      repo: 'react',
      branch: 'main/packages',
    });
    expect(parseGitHubInput('https://gitlab.com/user/repo')).toBeNull();
    expect(parseGitHubInput('')).toBeNull();
  });

  it('resolves relative imports and produces non-overlapping buildings', () => {
    const report = buildDemoRepo();
    expect(report.files.length).toBeGreaterThan(25);
    expect(report.edges.length).toBeGreaterThan(10);
    expect(report.city.districts.length).toBeGreaterThan(4);
    expect(report.city.buildings.length).toBe(report.files.length);

    // Check pairwise building non-overlap inside the same city plane
    const buildings = report.city.buildings;
    for (let i = 0; i < buildings.length; i++) {
      for (let j = i + 1; j < buildings.length; j++) {
        const a = buildings[i]!;
        const b = buildings[j]!;
        const overlapX = Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 0.01;
        const overlapZ = Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 - 0.01;
        expect(overlapX && overlapZ, `Overlap between ${a.filePath} and ${b.filePath}`).toBe(false);
      }
    }
  });

  it('flags deliberate demo findings accurately', () => {
    const report = buildDemoRepo();
    expect(report.risk.verdict).toBe('high');
    expect(report.findings.some((f) => f.filePath === 'package.json' && f.category === 'install-hook')).toBe(true);
    expect(report.findings.some((f) => f.filePath === 'scripts/postinstall.js')).toBe(true);
    expect(report.findings.some((f) => f.filePath === 'src/api/githubClient.ts' && f.severity === 'info')).toBe(true);
    expect(report.risk.limitations.length).toBeGreaterThanOrEqual(2);
  });

  it('handles empty repository inputs gracefully', () => {
    const report = analyzeRepository(
      {
        owner: 'empty',
        name: 'repo',
        source: 'local',
        defaultBranch: 'main',
        fetchedAt: new Date().toISOString(),
      },
      []
    );
    expect(report.files).toEqual([]);
    expect(report.findings).toEqual([]);
    expect(report.city.buildings).toEqual([]);
  });
});
