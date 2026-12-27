/** The clinic's agent: gets one request, searches its own chart until it sees the page that proves it, sends that page. */
import { chatJson, type ModelConfig } from '../llm/client.ts';
import { SEARCH_CHART } from './prompts.ts';

export interface ChartPage {
  /** The file name, which every passage carries in its title. */
  id: string;
  title: string;
}

export interface Search {
  words: string;
  /** Files the search brought back, best first. */
  found: string[];
}

export interface Found {
  searches: Search[];
  /** The page it chose, or empty when it gave up. */
  file: string;
  why: string;
}

export interface Hunt {
  request: string;
  /** What earlier patients learned about finding this kind of page. */
  lessons: readonly string[];
  /** Searches the chart and returns the passages, best first. */
  search: (words: string) => Promise<string[]>;
  /** The files that exist. A name outside this list is not accepted. */
  files: ReadonlySet<string>;
  most?: number;
  model?: string;
  config?: ModelConfig;
}

/** Each passage begins with its title: "Pharmacy fill history, file pharmacy-history". */
export const fileOf = (passage: string): string => /\bfile ([a-z0-9-]+)/.exec(passage)?.[1] ?? '';

export async function huntPage(hunt: Hunt): Promise<Found> {
  const { request, lessons, search, files, most = 6, model, config } = hunt;
  const searches: Search[] = [];
  const seen = new Map<string, string>();
  for (let round = 0; round <= most; round += 1) {
    const last = round === most;
    const answer = await chatJson<{ file?: unknown; search?: unknown; why?: unknown }>(
      {
        model,
        system: SEARCH_CHART,
        user:
          `Request: ${request}` +
          (lessons.length > 0
            ? `\n\nLessons from earlier patients:\n${lessons.map((item) => `- ${item}`).join('\n')}`
            : '') +
          `\n\nSearches so far: ${searches.map(({ words, found }) => `"${words}" (${found.length > 0 ? found.join(', ') : 'nothing'})`).join('; ') || 'none'}` +
          `\n\nPassages found:\n${[...seen.values()].join('\n---\n') || 'none yet'}` +
          (last ? '\n\nThere are no searches left: choose a file or leave it empty.' : ''),
        maxTokens: 500,
        accept: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
      },
      config,
    );
    const file = [...files].find((id) => seen.has(id) && String(answer.file ?? '').includes(id));
    if (file) return { searches, file, why: String(answer.why ?? '') };
    const words = String(answer.search ?? '').trim();
    if (last || words === '') break;
    const passages = await search(words);
    const found = [...new Set(passages.map(fileOf))].filter((id) => files.has(id));
    for (const passage of passages) if (files.has(fileOf(passage))) seen.set(fileOf(passage), passage);
    searches.push({ words, found });
  }
  return { searches, file: '', why: '' };
}
