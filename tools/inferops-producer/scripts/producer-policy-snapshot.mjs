/** Compare only trust policy bytes, not unrelated commits on protected develop. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function assertPolicySnapshot(prepared, current) {
  for (const file of ['publishers.json', 'producer-commissioning.json']) {
    const [before, after] = await Promise.all([
      readFile(resolve(prepared, 'config/releases', file)),
      readFile(resolve(current, 'config/releases', file)),
    ]);
    if (!before.equals(after)) throw new Error(`Producer policy changed during build: ${file}`);
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  assertPolicySnapshot(process.argv[2], process.argv[3]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
