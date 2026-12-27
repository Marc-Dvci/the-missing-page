import { describe, expect, it } from 'vitest';
import { findLeaks } from '../src/core/lesson.ts';

const names = ['Ruth Alvarez', 'Harbor Street Cardiology', 'Ngozi Okafor', 'Alder Pharmacy'];

describe('findLeaks', () => {
  it('lets a general lesson through', () => {
    expect(findLeaks('The pharmacy’s fill history proves an earlier treatment when the notes do not.', names)).toEqual(
      [],
    );
  });

  it.each([
    ['name', 'Ask Alder for the history.', 'Alder'],
    ['name', 'Dr. Okafor’s office had it.', 'Okafor'],
    ['date', 'It was filled on March 7, 2026.', 'March 7, 2026'],
    ['date', 'Stopped 05/06/2026 by the doctor.', '05/06/2026'],
    ['contact', 'Call 555 013 4477 to get it.', '555 013 4477'],
    ['contact', 'Write to ruth@example.org.', 'ruth@example.org'],
    ['number', 'Quote member WHP44710926.', 'WHP44710926'],
    ['number', 'It took 16 weeks.', '16'],
  ])('refuses a %s: %s', (what, lesson, text) => expect(findLeaks(lesson, names)).toContainEqual({ what, text }));

  it('does not mistake the word “street” for the clinic’s name', () => {
    expect(findLeaks('Ask the pharmacy on your street.', names)).toEqual([]);
  });
});
