import { randomUUID } from 'node:crypto';
import { link, rename, rm, writeFile } from 'node:fs/promises';

/** Write the complete artifact before publishing it at its stable path. */
export async function writeGeneratedContract(file: URL, content: string | Uint8Array, exclusive = false) {
  const temporary = new URL(file.href + '.' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    if (exclusive) await link(temporary, file);
    else await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
