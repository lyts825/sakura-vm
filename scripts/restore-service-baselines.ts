import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pins from '../server/service-contracts/released-baselines.json';
import { SERVICE_RELEASE_DIRECTORY, serviceReleaseVersion } from './service-compatibility.ts';
import { writeGeneratedContract } from './write-generated-contract.ts';

const root = new URL('../', import.meta.url);
const directory = new URL(SERVICE_RELEASE_DIRECTORY + '/', root);
const digest = (content: Uint8Array) => createHash('sha256').update(content).digest('hex');
const gitOptions = { cwd: fileURLToPath(root), windowsHide: true, maxBuffer: 8 * 1024 * 1024 };

async function existingFile(file: URL) {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

await mkdir(directory, { recursive: true });
for (const [filename, expected] of Object.entries(pins.sha256)) {
  if (!filename.endsWith('.json') || !serviceReleaseVersion.test(filename.slice(0, -5)))
    throw new Error('Invalid released baseline path: ' + filename);
  const destination = new URL(filename, directory);
  const verify = (content: Buffer) => {
    if (digest(content) !== expected) throw new Error('Released baseline differs from its pin: ' + filename);
  };
  const existing = await existingFile(destination);
  if (existing) {
    verify(existing);
    continue;
  }
  const path = SERVICE_RELEASE_DIRECTORY + '/' + filename;
  const historical = spawnSync('git', ['show', `${pins.archiveCommit}:${path}`], gitOptions);
  const bytes = historical.status === 0
    ? historical.stdout
    : execFileSync('curl', ['--fail', '--location', '--silent', '--show-error', '--max-time', '60',
        '--proto', '=https', '--proto-redir', '=https',
        `https://raw.githubusercontent.com/lyts825/sakura-vm/${pins.archiveCommit}/${path}`], gitOptions);
  verify(bytes);
  try {
    await writeGeneratedContract(destination, bytes, true);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    verify(await readFile(destination));
  }
}
console.log(`Verified ${Object.keys(pins.sha256).length} pinned service baselines.`);
