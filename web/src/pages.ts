/** Turns what a visitor adds (text, a photo, a PDF) into pages the reader can work on. */
import type { EvidenceKind } from '../../src/core/evidence.ts';

export interface ReadPage {
  text: string;
  treatment: string;
  condition: string;
  topic: string | null;
  proves: { kind: EvidenceKind; detail: string; quote: string }[];
  /** What a denial letter itself names as missing. */
  asks: { kind: EvidenceKind; quote: string }[];
}

const LONG_SIDE = 1700;
const PDF_PAGES = 6;
const PATIENCE = 20_000;

function toJpeg(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, LONG_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

async function pdfPages(file: File): Promise<string[]> {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url').then((found) => found.default),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const opened = await pdf.getDocument({ data: await file.arrayBuffer() }).promise;
  const pictures: string[] = [];
  for (let number = 1; number <= Math.min(opened.numPages, PDF_PAGES); number += 1) {
    const page = await opened.getPage(number);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    pictures.push(toJpeg(canvas, canvas.width, canvas.height));
  }
  return pictures;
}

/** A file that cannot be opened in a reasonable time counts as one that cannot be opened. */
const inTime = <T>(work: Promise<T>): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the file took too long to open')), PATIENCE)),
  ]);

export async function picturesOf(file: File): Promise<string[]> {
  if (file.type === 'application/pdf') return inTime(pdfPages(file));
  const bitmap = await createImageBitmap(file);
  return [toJpeg(bitmap, bitmap.width, bitmap.height)];
}

/** Posts JSON and gives back the answer, or throws the server's own sentence. */
export async function ask<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const answer = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(answer.error ?? 'The page reader did not answer. Try again in a minute.');
  return answer;
}

export const readPage = (page: { text: string } | { image: string }): Promise<ReadPage> => ask('/api/read', page);

/** A page's first line in capitals is usually who sent it; the first words are enough to recognise it. */
export function pageTitle(text: string): string {
  const line = text.split('\n').find((candidate) => candidate.trim().length > 3) ?? 'Page';
  const name = line.trim().replace(/[*#_]+/g, '');
  const plain =
    name === name.toUpperCase()
      ? name.toLowerCase().replace(/(^|[\s-])[a-z]/g, (letter) => letter.toUpperCase())
      : name;
  return plain.length > 38 ? `${plain.slice(0, 36)}…` : plain;
}
