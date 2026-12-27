/** Shared set-up for scripts that call Meko: the key, the datapacks and the lifetime budget kept on disk. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Budget, Meko, type Meter, type PackName } from '../src/meko/client.ts';

const STATE = 'raw/meko.json';

/** Kept under the Free plan's allowance, which never renews. */
export const LIMITS: Record<Meter, number> = {
  turns: 450,
  memoryAdds: 2000,
  contextSearches: 500,
  memorySearches: 100,
  knowledgeSearches: 900,
};

/** Every datapack of the project: the shared memory, one per patient, one per clinic, and two for the tests. */
export type Pack = 'decisions' | 'ruth' | 'daniel' | 'harbor' | 'lakeside' | 'charts' | 'past';

/** What a case may reach: the shared memory, its own patient and that patient's clinic. */
const CASES: Record<string, Record<PackName, Pack>> = {
  ruth: { decisions: 'decisions', patient: 'ruth', clinic: 'harbor' },
  daniel: { decisions: 'decisions', patient: 'daniel', clinic: 'lakeside' },
};

interface State {
  used: Partial<Record<Meter, number>>;
  packs: Partial<Record<Pack, string>>;
  project?: { id: string; folders: Record<string, string> };
}

export function readState(): State {
  return existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as State) : { used: {}, packs: {} };
}

export function saveState(change: Partial<State>): void {
  mkdirSync('raw', { recursive: true });
  writeFileSync(STATE, JSON.stringify({ ...readState(), ...change }, null, 2));
}

export function openMeko(): Meko {
  const apiKey = process.env.MEKO_API_KEY;
  if (!apiKey) throw new Error('MEKO_API_KEY is not set');
  // Two scripts may run at once, so each call adds one to what the file says now.
  const add = (meter: Meter) => {
    const { used } = readState();
    saveState({ used: { ...used, [meter]: (used[meter] ?? 0) + 1 } });
  };
  return new Meko({ apiKey, budget: new Budget(LIMITS, readState().used, add) });
}

export function packId(name: Pack): string {
  const id = readState().packs[name];
  if (!id) throw new Error(`no ${name} datapack yet: run node --env-file=.env pipeline/setup.ts`);
  return id;
}

export function packsOf(caseId: string): Record<PackName, string> {
  const packs = CASES[caseId];
  if (!packs) throw new Error(`no datapacks for ${caseId}`);
  return { decisions: packId(packs.decisions), patient: packId(packs.patient), clinic: packId(packs.clinic) };
}

/** For work that only concerns one datapack. The other two names lead nowhere. */
export const onlyPack = (name: 'decisions' | 'clinic', pack: Pack): Record<PackName, string> => ({
  decisions: '',
  patient: '',
  clinic: '',
  [name]: packId(pack),
});
