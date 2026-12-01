import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

/**
 * Operational script checks.
 *
 * The seed and ensure-indexes scripts are part of the deployment path, so
 * their contract is checked here: the npm scripts must exist, the scripts must
 * fail loudly rather than silently, and the seed must refuse to run without an
 * explicit opt-in.
 */

const ROOT = process.cwd();
const packageJson = JSON.parse(
  readFileSync(join(ROOT, 'package.json'), 'utf8'),
) as { scripts: Record<string, string> };

/** The current environment with one variable removed. */
function withoutEnv(name: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env[name];
  return env;
}

describe('operational scripts', () => {
  it('exposes the seed and ensure-indexes npm scripts', () => {
    expect(packageJson.scripts.seed).toContain('scripts/seed.ts');
    expect(packageJson.scripts['ensure-indexes']).toContain(
      'scripts/ensure-indexes.ts',
    );
  });

  it('fails with a clear message when MONGODB_URI is missing', async () => {
    const env = withoutEnv('MONGODB_URI');

    await expect(
      execFileAsync('npx.cmd', ['tsx', 'scripts/ensure-indexes.ts'], {
        cwd: ROOT,
        env,
        timeout: 60_000,
        shell: true,
      }),
    ).rejects.toThrow(/MONGODB_URI is not set/);
  });

  it('refuses to seed without the explicit opt-in', async () => {
    const env = { ...withoutEnv('MONGODB_URI'), SEED_ALLOW: 'false' };

    await expect(
      execFileAsync('npx.cmd', ['tsx', 'scripts/seed.ts'], {
        cwd: ROOT,
        env,
        timeout: 60_000,
        shell: true,
      }),
    ).rejects.toThrow(/Refusing to seed/);
  });

  it('documents the seed guard in the example environment file', () => {
    const example = readFileSync(join(ROOT, '.env.example'), 'utf8');

    expect(example).toContain('SEED_ALLOW');
    expect(example).toContain('MONGODB_URI');
  });
});
