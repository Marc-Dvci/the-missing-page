/** Shared set-up for scripts that call Meko: the key, the datapacks and the lifetime budget kept on disk. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Budget, Meko, type Meter, type PackName } from '../src/meko/client.ts';

const STATE = 'raw/meko.json';

/** Kept under the Free plan's allowance, which never renews. */
export const LIMITS: Record<Meter, number> = {
  turns: 450,
  memoryAdds: 2000,
  contextSearches: 450,
  memorySearches: 100,
  knowledgeSearches: 100,
};

interface State {
  used: Partial<Record<Meter, number>>;
  packs: Partial<Record<PackName, string>>;
  project?: { id: string; folders: Record<string, string> };
  cards: Record<string, string>;
}

export function readState(): State {
  return existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as State) : { used: {}, packs: {}, cards: {} };
}

export function saveState(change: Partial<State>): void {
  mkdirSync('raw', { recursive: true });
  writeFileSync(STATE, JSON.stringify({ ...readState(), ...change }, null, 2));
}

export function openMeko(): Meko {
  const apiKey = process.env.MEKO_API_KEY;
  if (!apiKey) throw new Error('MEKO_API_KEY is not set');
  return new Meko({ apiKey, budget: new Budget(LIMITS, readState().used, (used) => saveState({ used })) });
}

export function packIds(): Record<PackName, string> {
  const { packs } = readState();
  for (const name of ['decisions', 'patient', 'next-patient', 'clinic'] as const) {
    if (!packs[name]) throw new Error(`no ${name} datapack yet: run node --env-file=.env pipeline/setup.ts`);
  }
  return packs as Record<PackName, string>;
}
