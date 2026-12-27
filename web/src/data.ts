/** Loads the files the build step wrote. Each is fetched once. */
import { useEffect, useState } from 'preact/hooks';
import type { CaseRun } from '../../src/agents/run-log.ts';
import type { Archive } from '../../src/core/archive.ts';
import type { TopicSummary } from '../../src/core/card.ts';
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
  memory: Score;
  habit: Score;
  modelAlone?: Score & { model: string };
  curve: (Score & { year: number; decisions: number })[];
}

export interface Score {
  cases: number;
  first: number;
  firstThree: number;
}
