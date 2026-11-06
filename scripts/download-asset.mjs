import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

async function digest(path, algorithm) {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

// Publish only a verified, complete download. Each attempt owns its temporary file.
export async function downloadAsset(fetch, url, path, algorithm, expected, headers) {
  try {
    if (await digest(path, algorithm) === expected) return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const temp = path + '.' + randomUUID() + '.part';
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(new Error('Download timed out')), 900_000);
    try {
      console.log('Downloading ' + url + ' (attempt ' + attempt + ')');
      const response = await fetch(url, { headers, signal: deadline.signal });
      if (!response.ok || !response.body) throw new Error('Download failed: HTTP ' + response.status);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temp, { flags: 'wx' }), { signal: deadline.signal });
      if (await digest(temp, algorithm) !== expected) throw new Error(algorithm + ' digest mismatch: ' + url);
      await rename(temp, path);
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      console.warn('Download attempt failed: ' + (error.cause?.message || error.message));
      await delay(500 * attempt);
    } finally {
      clearTimeout(timer);
      await rm(temp, { force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [url, path, expected] = process.argv.slice(2);
  if (!url?.startsWith('https://') || !path || !/^[a-f0-9]{64}$/i.test(expected ?? ''))
    throw new Error('Expected an HTTPS asset URL, output path and SHA-256');
  const { networkFor, networkRuntime } = await import('./network-client.mjs');
  try {
    await downloadAsset(networkFor('tool:setup').fetch, url, path, 'sha256', expected.toLowerCase(), {
      Accept: 'application/octet-stream', 'User-Agent': 'Sakura-build',
    });
  } finally {
    await networkRuntime.close();
  }
}
