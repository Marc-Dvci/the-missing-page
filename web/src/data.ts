/** Loads the files the build step wrote. Each is fetched once. */
import { useEffect, useState } from 'preact/hooks';
import type { CaseRun } from '../../src/agents/run-log.ts';
import type { Archive } from '../../src/core/archive.ts';
import type { TopicSummary } from '../../src/core/card.ts';
import { shardOf } from '../../src/core/shards.ts';
import { type PackedArchive, unpackArchive } from '../../src/core/store.ts';

const cache = new Map<string, Promise<unknown>>();

export function load<T>(path: string): Promise<T> {
  const found = cache.get(path);
  if (found) return found as Promise<T>;
  const request = fetch(`/data/${path}`).then((response) => {
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    return response.json();
  });
  cache.set(path, request);
  request.catch(() => cache.delete(path));
  return request as Promise<T>;
}

/** The full text of one decision, from the small compressed file that holds it. */
async function loadDecision(id: string): Promise<string> {
  const path = `decisions/${shardOf(id)}.json.gz`;
  const found = cache.get(path) as Promise<Record<string, string>> | undefined;
  const request =
    found ??
    fetch(`/data/${path}`).then(async (response) => {
      if (!response.ok || !response.body) throw new Error(`${path} answered ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      // Some servers unpack the file on the way.
      if (bytes[0] !== 0x1f) return JSON.parse(new TextDecoder().decode(bytes));
      const open = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(open).json();
    });
  cache.set(path, request);
  request.catch(() => cache.delete(path));
  const text = (await request)[id];
  if (!text) throw new Error(`no text for ${id}`);
  return text;
}

export function useDecision(id: string): Loaded<string> {
  const [state, setState] = useState<Loaded<string>>({ value: null, error: null });
  useEffect(() => {
    let live = true;
    loadDecision(id).then(
      (value) => live && setState({ value, error: null }),
      (error) => live && setState({ value: null, error: String(error) }),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return state;
}

export interface Loaded<T> {
  value: T | null;
  error: string | null;
}

export function useFile<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { path: string | null }>({ value: null, error: null, path: null });
  useEffect(() => {
    if (!path) return;
    let live = true;
    load<T>(path).then(
      (value) => live && setState({ value, error: null, path }),
      (error) => live && setState({ value: null, error: String(error), path }),
    );
    return () => {
      live = false;
    };
  }, [path]);
  return state.path === path ? state : { value: null, error: null };
}

export interface ArchiveFile {
  archive: Archive;
  source: PackedArchive['source'];
}

let opened: Promise<ArchiveFile> | null = null;

export function useArchive(): Loaded<ArchiveFile> {
  const [state, setState] = useState<Loaded<ArchiveFile>>({ value: null, error: null });
  useEffect(() => {
    opened ??= load<PackedArchive>('archive.json').then((packed) => ({
      archive: unpackArchive(packed),
      source: packed.source,
    }));
    opened.then(
      (value) => setState({ value, error: null }),
      (error) => setState({ value: null, error: String(error) }),
    );
  }, []);
  return state;
}

export const useRun = (id: string) => useFile<CaseRun>(`runs/${id}.json`);
export const useTopic = (id: string | null) => useFile<TopicSummary>(id ? `topics/${id}.json` : null);

export interface Evaluation {
  testFrom: number;
  archiveUntil: number;
  cases: number;
  model: string;
  withMemory: Score;
  alone: Score;
  counting: Score;
  habit: Score;
  /** Questions in the reviewers' own words, and how many brought back the right card. */
  asked: number;
  cardFound: number;
  larger: { model: string; alone: Score; withMemory: Score };
  reader: {
    decisions: number;
    agree: number;
    kinds: number;
    kindsShared: number;
    judged: number;
    judgedAlike: number;
    ours: Score;
    theirs: Score;
  };
  curve: (Score & { year: number; decisions: number })[];
}

export interface Score {
  cases: number;
  first: number;
  firstThree: number;
}
