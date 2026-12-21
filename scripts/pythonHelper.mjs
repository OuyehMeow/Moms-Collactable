import { execFileSync } from 'node:child_process';

/**
 * Find a working Python interpreter that can import Pillow (`PIL`).
 * Checks candidates in order:
 *   1. $PYTHON env var (if set)
 *   2. `python3`
 *   3. `python` (standard on Windows python.org installs)
 *   4. `py -3` (Windows Python Launcher)
 *
 * Returns `{ cmd, prefixArgs }` or `null` if none succeed.
 */
export function findPythonWithPillow(env = process.env) {
  const candidates = [];
  if (env.PYTHON && env.PYTHON.trim()) {
    candidates.push([env.PYTHON.trim(), []]);
  }
  candidates.push(['python3', []], ['python', []], ['py', ['-3']]);

  for (const [cmd, prefixArgs] of candidates) {
    try {
      execFileSync(cmd, [...prefixArgs, '-c', 'import PIL'], {
        stdio: 'ignore',
      });
      return { cmd, prefixArgs };
    } catch {
      // Try next candidate
    }
  }
  return null;
}
