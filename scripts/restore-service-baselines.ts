import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import pins from '../apps/controller/src/service-contracts/released-baselines.json';
import { SERVICE_RELEASE_DIRECTORY, serviceReleaseVersion } from './service-compatibility.ts';
import { writeGeneratedContract } from './write-generated-contract.ts';

const root = new URL('../', import.meta.url);
const directory = new URL(SERVICE_RELEASE_DIRECTORY + '/', root);
const legacyDirectory = 'server/service-contracts/releases';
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

function download(url: string) {
  return execFileSync('curl', ['--fail', '--location', '--silent', '--show-error', '--max-time', '60',
    '--proto', '=https', '--proto-redir', '=https', url], gitOptions);
}

const localArchive = process.env.SAKURA_SERVICE_BASELINES_ARCHIVE;
let archived: Record<string, string> | undefined;
let archiveUnavailable = false;
async function archivedBaseline(filename: string) {
  if (archiveUnavailable) return undefined;
  if (!archived) {
    let compressed: Buffer;
    if (localArchive) compressed = await readFile(localArchive);
    else {
      try {
        compressed = download(`https://github.com/lyts825/sakura-vm/releases/download/${pins.archiveTag}/${pins.archiveAsset}`);
      } catch {
        archiveUnavailable = true;
        return undefined;
      }
    }
    if (digest(compressed) !== pins.archiveSha256) throw new Error('Released baseline archive differs from its pin');
    archived = JSON.parse(gunzipSync(compressed, { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8'));
  }
  const content = archived?.[filename];
  if (typeof content !== 'string') throw new Error('Released baseline archive lacks ' + filename);
  return Buffer.from(content);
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
  const path = legacyDirectory + '/' + filename;
  const historical = localArchive ? undefined : spawnSync('git', ['show', `${pins.archiveCommit}:${path}`], gitOptions);
  const bytes = historical?.status === 0
    ? historical.stdout
    : await archivedBaseline(filename) ??
      download(`https://raw.githubusercontent.com/lyts825/sakura-vm/${pins.archiveCommit}/${path}`);
  verify(bytes);
  try {
    await writeGeneratedContract(destination, bytes, true);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    verify(await readFile(destination));
  }
}
console.log(`Verified ${Object.keys(pins.sha256).length} pinned service baselines.`);
