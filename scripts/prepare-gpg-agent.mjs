/** 将来宾 GPG agent 固定辅助源码复制为服务器资源，计算文件摘要及整体构建身份。
 * Package fixed GnuPG guest resources with source provenance so project forwarding uses the verified implementation. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.cwd();
const bytes = await readFile(join(root, 'apps/controller/src', 'gpg-agent-broker.py'));
if (!bytes.length || bytes.length > 262144 || Buffer.from(bytes.toString('utf8'), 'utf8').compare(bytes) !== 0)
  throw new Error('GPG Agent broker source is invalid');
const target = join(root, '.sakura-server', 'assets', 'gpg-agent');
const manifest = { version: 1, file: 'broker.py', size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex') };
await mkdir(target, { recursive: true });
await writeFile(join(target, manifest.file), bytes);
await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
