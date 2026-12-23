import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = { timers: serviceRef('flow-timers', 'flowTimers', serviceContracts.FlowTimers) };
