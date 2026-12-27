/** The live run: asks the server's agents, and hears about each step as it happens. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Decided } from '../../src/agents/decide.ts';
import type { SharedLesson } from '../../src/agents/lessons.ts';
import type { Live } from '../../src/server/app.ts';
import type { Asked } from '../../src/server/counting.ts';
import type { ReadPage } from './pages.ts';

export type Found = Extract<Live, { step: 'found' }>;

export interface Run {
  state: 'idle' | 'running' | 'done' | 'failed';
  query?: string;
  found?: Found;
  decided?: Decided;
  lessons: SharedLesson[];
  /** What YugabyteDB was asked. */
  statements?: Asked[];
  ms?: number;
  trace?: { conversation: string; message: string };
  error?: string;
}

const NOTHING: Run = { state: 'idle', lessons: [] };

const after = (run: Run, line: Live): Run => {
  if (line.step === 'librarian') return { ...run, query: line.query };
  if (line.step === 'found') return { ...run, found: line };
  if (line.step === 'decided') {
    const { decided, lessons, statements, ms } = line;
    return { ...run, state: 'done', decided, lessons, statements, ms };
  }
  if (line.step === 'trace') return { ...run, trace: line };
  if (line.step === 'failed') return { ...run, state: 'failed', error: line.error };
  return run;
};

async function listen(body: unknown, signal: AbortSignal, hear: (line: Live) => void): Promise<void> {
  const response = await fetch('/api/decide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? 'The agents did not answer.');
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    rest += value ?? '';
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) if (line) hear(JSON.parse(line) as Live);
    if (done) return;
  }
}

/** Runs the agents again whenever the treatment or the pages change, until `asked` says the visitor has the answer. */
export function useAgents(topic: string | null, pages: readonly ReadPage[], ready: boolean): Run {
  const [run, setRun] = useState<Run>(NOTHING);
  const running = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!topic || !ready) {
      if (!topic) setRun(NOTHING);
      return;
    }
    running.current?.abort();
    const mine = new AbortController();
    running.current = mine;
    setRun({ ...NOTHING, state: 'running' });
    const body = {
      topic,
      treatment: pages.find((page) => page.topic === topic)?.treatment ?? '',
      condition: pages.find((page) => page.condition)?.condition ?? '',
      facts: pages.flatMap((page) => page.proves),
      asks: pages.flatMap((page) => page.asks),
    };
    listen(body, mine.signal, (line) => {
      if (!mine.signal.aborted) setRun((before) => after(before, line));
    }).then(
      () => {
        if (!mine.signal.aborted)
          setRun((before) => (before.state === 'running' ? { ...before, state: 'failed' } : before));
      },
      (problem) => {
        if (!mine.signal.aborted) setRun((before) => ({ ...before, state: 'failed', error: problem.message }));
      },
    );
  }, [topic, pages, ready]);
  return run;
}
