/** Lessons patients leave for each other: how they are stored in Collective Memory, written, checked and confirmed. */
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind } from '../core/evidence.ts';
import { findLeaks, type Leak } from '../core/lesson.ts';
import { chatJson, type ModelConfig } from '../llm/client.ts';
import { CHECK_LESSON, WRITE_LESSON } from './prompts.ts';

export interface SharedLesson {
  id: string;
  kind: EvidenceKind;
  text: string;
  /** How many later patients found the same thing and said so. */
  confirmed: number;
}

const opening = (kind: EvidenceKind): string => `Lesson: how to prove ${EVIDENCE[kind].label.toLowerCase()}. `;
const CONFIRMS = /^Confirmed by another patient: lesson (\S+?)(?:, ticket (\S+))?$/;

export const storedLesson = (kind: EvidenceKind, text: string): string => `${opening(kind)}${text}`;
/** `ticket` tells one visitor's yes from another's, so that the same yes sent twice counts once. */
export const storedConfirmation = (id: string, ticket = ''): string =>
  `Confirmed by another patient: lesson ${id}${ticket === '' ? '' : `, ticket ${ticket}`}`;

/** Reads the promoted memories of the shared datapack back into lessons, the most confirmed first. */
export function readLessons(memories: readonly { id?: string; data?: string }[]): SharedLesson[] {
  const yes = new Map<string, Set<string>>();
  for (const { id: own = '', data = '' } of memories) {
    const [, lesson, ticket = own] = CONFIRMS.exec(data.trim()) ?? [];
    if (lesson) yes.set(lesson, (yes.get(lesson) ?? new Set()).add(ticket));
  }
  return memories
    .flatMap(({ id = '', data = '' }) => {
      const kind = EVIDENCE_KINDS.find((candidate) => data.startsWith(opening(candidate)));
      return kind ? [{ id, kind, text: data.slice(opening(kind).length), confirmed: yes.get(id)?.size ?? 0 }] : [];
    })
    .sort((a, b) => b.confirmed - a.confirmed);
}

export interface Draft {
  text: string;
  leaks: Leak[];
}

export interface LessonDraft {
  drafts: Draft[];
  /** The draft that passed, or empty. */
  text: string;
  /** An earlier lesson that already says it. Then this patient confirms that one, and the memory doesn't repeat itself. */
  same: SharedLesson | null;
}

export async function draftLesson(request: {
  kind: EvidenceKind;
  page: { title: string; text: string };
  known: readonly SharedLesson[];
  /** Names known to belong to the case. The rule refuses other names too. */
  names: readonly string[];
  model?: string;
  config?: ModelConfig;
}): Promise<LessonDraft> {
  const { kind, page, names, model, config } = request;
  const known = request.known.filter((lesson) => lesson.kind === kind);
  const drafts: Draft[] = [];
  let feedback = '';
  for (let round = 0; round < 3; round += 1) {
    const { lesson, same } = await chatJson<{ lesson?: unknown; same?: unknown }>(
      {
        model,
        system: WRITE_LESSON,
        user: `The document that was missing: ${EVIDENCE[kind].label}.\nWhat was found: ${page.title}\nWhat it shows:\n${page.text}\n\nEarlier lessons:\n${known.map((item, index) => `${index + 1}. ${item.text}`).join('\n') || 'none'}${feedback}`,
        maxTokens: 400,
        accept: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
      },
      config,
    );
    const repeated = known[Number(same) - 1];
    if (repeated) return { drafts, text: '', same: repeated };
    const text = String(lesson ?? '').trim();
    const leaks = findLeaks(text, names);
    drafts.push({ text, leaks });
    if (text !== '' && leaks.length === 0) return { drafts, text, same: null };
    feedback = `\n\nYour last version was refused because it contains: ${leaks.map((leak) => leak.text).join(', ')}. Write it without names, dates or numbers, and start each sentence with an ordinary word.`;
  }
  return { drafts, text: '', same: null };
}

/** A second look at a text that a stranger's page led to. */
export async function mayBeShared(text: string, config?: ModelConfig): Promise<boolean> {
  const { ok } = await chatJson<{ ok?: unknown }>({ system: CHECK_LESSON, user: text, maxTokens: 40 }, config);
  return ok === true;
}
