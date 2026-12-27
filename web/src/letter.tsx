/** An appeal letter, each sentence beside the page or the decision it stands on. */
import type { CheckedSentence } from '../../src/core/letter.ts';

export function LetterText({ letter, nameOf }: { letter: CheckedSentence[]; nameOf: (source: string) => string }) {
  return (
    <ol>
      {letter.map((sentence) => (
        <li key={sentence.text}>
          <span class="typed">{sentence.text}</span>
          <span class="sources">{sentence.sources.map(nameOf).join(', ')}</span>
        </li>
      ))}
    </ol>
  );
}
