import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const output = new URL('packages/contracts/src/contracts/api-client.generated.ts', root);
if (!existsSync(output)) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/api-contracts.ts'], {
    cwd: fileURLToPath(root),
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
