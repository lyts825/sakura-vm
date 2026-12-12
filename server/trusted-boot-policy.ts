/** The snapshot owner must see enabled policies even before the boot provider registers. */
import { join } from 'node:path';
import { z } from 'zod';
import { readStore } from './local-store.ts';
import { DATA } from './paths.ts';

export const trustedBootPolicyFile = join(DATA, 'trusted-boot.json');
export const trustedBootPolicy = z.object({ enabled: z.boolean() }).strict();
const policies = z.record(z.uuid(), trustedBootPolicy);

export async function readTrustedBootPolicies() {
  return policies.parse(await readStore(trustedBootPolicyFile, () => ({})));
}
