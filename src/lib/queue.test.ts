import { describe, expect, it } from 'vitest';
import { createIdea, DAY_MS, effectivePriority, inferCategory, latestPop, orderIdeas, PriorityQueue, rankingPriority, seedIdeas, type Category, type Idea, type NoteColor } from './queue';

const NOW = Date.parse('2026-10-08T12:00:00Z');
const UTC_MIDNIGHT = Date.parse('2026-10-08T00:00:00Z');
const HOUR = 60 * 60 * 1000;
function idea(id: string, priority: number, ageHours = 0): Idea {
  return { id, priority, text: id, context: '', category: 'General', color: 'yellow', created_at: new Date(NOW - ageHours * HOUR).toISOString(), reviewed_at: null };
}

describe('undo pop', () => {
  const first = { ...idea('first', 4), reviewed_at: '2026-10-08T10:00:00Z' };
  const last = { ...idea('last', 2), reviewed_at: '2026-10-08T11:00:00Z' };

  it('undoes in reverse pop order and keeps the latest entry available for retry', () => {
    const history = [first, last];
    const edited = { ...last, text: 'Updated after review' };
    expect(latestPop(history, [first, edited])).toBe(edited);
    expect(history).toHaveLength(2);
    history.pop();
    expect(latestPop(history, [first])).toBe(first);
  });

  it('skips cleared ideas and newer reviews of the same idea', () => {
    const history = [first, last];
    expect(latestPop(history, [{ ...last, reviewed_at: '2026-10-08T11:30:00Z' }])).toBeUndefined();
    expect(history).toHaveLength(0);
  });

  it('never restores unrelated reviewed ideas', () => {
    expect(latestPop([], [last])).toBeUndefined();
    expect(latestPop([first, last], [first])).toBe(first);
  });
});

describe('priority aging', () => {
  it('adds one point per UTC day up to 10 and never ages future notes backward', () => {
    const note = idea('a', 8);
    expect(effectivePriority(note, UTC_MIDNIGHT + DAY_MS - 1)).toBe(8);
    expect(effectivePriority(note, UTC_MIDNIGHT + DAY_MS)).toBe(9);
    expect(effectivePriority(note, UTC_MIDNIGHT + 2 * DAY_MS)).toBe(10);
    expect(effectivePriority(idea('future', 4, -72), NOW)).toBe(4);
  });

  it('boosts only starting 9s and 10s for exactly 48 hours, with normal aging underneath', () => {
    for (const priority of [9, 10]) {
      const note = idea('fresh', priority);
      for (const offset of [0, DAY_MS, 2 * DAY_MS - 1]) {
        expect(effectivePriority(note, NOW + offset)).toBe(priority);
        expect(rankingPriority(note, NOW + offset)).toBe(priority + 5);
      }
      expect(effectivePriority(note, NOW + 2 * DAY_MS)).toBe(priority + 1);
      expect(rankingPriority(note, NOW + 2 * DAY_MS)).toBe(priority + 1);
      expect(note.priority).toBe(priority);
    }
    expect(effectivePriority(idea('eight', 8, 24), NOW)).toBe(9);
  });

  it('recalculates existing ideas at each doubling threshold and caps at 15', () => {
    const note = idea('old', 3);
    const atTen = UTC_MIDNIGHT + 7 * DAY_MS;
    for (const [i, days] of [2, 6, 14, 30, 62].entries()) {
      expect(effectivePriority(note, atTen + days * DAY_MS - 1)).toBe(10 + i);
      expect(effectivePriority(note, atTen + days * DAY_MS)).toBe(11 + i);
    }
    expect(effectivePriority(note, NOW + 10000 * DAY_MS)).toBe(15);
  });
});

describe('queue ordering', () => {
  it('alternates newest and oldest within each score and starting priority', () => {
    const input = [
      idea('middle', 10, 100 * 24), idea('oldest', 10, 300 * 24), idea('fresh', 10),
      idea('next-oldest', 10, 200 * 24), idea('recent', 10, 70 * 24),
      idea('low-base', 1, 500 * 24), idea('nine', 9),
    ];
    const original = structuredClone(input);
    const expected = ['fresh', 'oldest', 'recent', 'next-oldest', 'middle', 'low-base', 'nine'];
    expect(orderIdeas(input, NOW).map(i => i.id)).toEqual(expected);
    expect(input).toEqual(original);
    const queue = new PriorityQueue(input, NOW);
    expect(queue.peek()?.id).toBe('fresh');
    expect(Array.from({ length: queue.size }, () => queue.pop()?.id)).toEqual(expected);
    expect(queue.pop()).toBeUndefined();
  });

  it('uses score before starting priority, then starts each tied group with newest', () => {
    const input = [idea('old-nine', 9, 45 * 24), idea('eight', 8, 97 * 24),
      idea('fresh-nine', 9), idea('ten', 10, 34 * 24), idea('ancient-nine', 9, 59 * 24)];
    expect(orderIdeas(input, NOW).map(i => i.id)).toEqual(['eight', 'ten', 'fresh-nine', 'ancient-nine', 'old-nine']);
  });

  it('re-ranks on boost expiry without changing stored fields or rejuvenating restored cards', () => {
    const old = idea('old', 1, 20 * 24);
    const fresh = idea('fresh', 10);
    expect(orderIdeas([old, fresh], NOW)).toEqual([fresh, old]);
    expect(orderIdeas([old, fresh], NOW + 2 * DAY_MS)).toEqual([old, fresh]);
    expect(old.priority).toBe(1);
    expect(old.created_at).toBe(new Date(NOW - 20 * DAY_MS).toISOString());
  });

  it('breaks identical timestamps deterministically and reorders after pushes', () => {
    const queue = new PriorityQueue([idea('z', 5), idea('a', 5)], NOW);
    expect(queue.peek()?.id).toBe('a');
    queue.push(idea('urgent', 10));
    expect(queue.pop()?.id).toBe('urgent');
    expect(queue.pop()?.id).toBe('a');
    expect(queue.pop()?.id).toBe('z');
    expect(queue.size).toBe(0);
  });

  it('returns each note exactly once even for many ties', () => {
    const input = Array.from({ length: 200 }, (_, i) => idea(String(i), i % 10 + 1, (i * 83) % 3500));
    const ordered = orderIdeas(input, NOW);
    expect(ordered).toHaveLength(input.length);
    expect(new Set(ordered)).toEqual(new Set(input));
    expect(orderIdeas([...input].reverse(), NOW)).toEqual(ordered);
    const ranks = ordered.map(i => 11 * rankingPriority(i, NOW) + i.priority);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
  });
});

describe('idea creation', () => {
  it('trims input, infers category, and supplies defaults', () => {
    const result = createIdea({ text: '  Learn Python  ', context: '  Start small.  ' }, NOW);
    expect(result).toMatchObject({ text: 'Learn Python', context: 'Start small.', category: 'Computer science', priority: 5, color: 'yellow', created_at: new Date(NOW).toISOString(), reviewed_at: null });
    expect(result.id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
  });
  it('keeps manual category overrides and context entirely user supplied', () => {
    const automatic = createIdea({ text: 'A new thought', context: 'A calculus theorem' }, NOW);
    expect(automatic.category).toBe('General');
    expect(automatic.context).toBe('A calculus theorem');
    const manual = createIdea({ text: 'Learn Python', category: 'Personal' }, NOW);
    expect(manual.category).toBe('Personal');
    expect(manual.context).toBe('');
    expect(manual.created_at).toBe(new Date(NOW).toISOString());
    expect(Object.keys(manual).sort()).toEqual(['id', 'text', 'context', 'category', 'priority', 'color', 'created_at', 'reviewed_at'].sort());
  });
  it('rejects blank and oversized text or context', () => {
    expect(() => createIdea({ text: ' \n ' })).toThrow();
    expect(() => createIdea({ text: 'a'.repeat(2001) })).toThrow();
    expect(() => createIdea({ text: 'Valid', context: 'a'.repeat(4001) })).toThrow();
    expect(() => createIdea({ text: 'a'.repeat(2000), context: 'a'.repeat(4000) })).not.toThrow();
  });
  it('rejects invalid priorities and unsupported categories or colors', () => {
    for (const priority of [0, 11, 1.5, NaN, Infinity]) expect(() => createIdea({ text: 'Valid', priority })).toThrow();
    expect(() => createIdea({ text: 'Valid', category: 'Unknown' as Category })).toThrow();
    expect(() => createIdea({ text: 'Valid', color: 'orange' as NoteColor })).toThrow();
  });
});

describe('categories and demos', () => {
  it('matches whole words without classifying substrings', () => {
    expect(inferCategory('Try CALCULUS and algebra')).toBe('Mathematics');
    expect(inferCategory('Learn computer science')).toBe('Computer science');
    expect(inferCategory('Build a side project')).toBe('Projects');
    expect(inferCategory('Read a novel')).toBe('Reading');
    expect(inferCategory('Plan a family vacation')).toBe('Personal');
    expect(inferCategory('Decode the bookshelf')).toBe('General');
  });
  it('creates seven distinct valid seed ideas', () => {
    const seeds = seedIdeas(NOW);
    expect(seeds).toHaveLength(7);
    expect(new Set(seeds.map(({ id }) => id)).size).toBe(7);
    expect(seeds.some(({ category }) => category === 'Mathematics')).toBe(true);
    expect(seeds.some(({ category }) => category === 'Projects')).toBe(true);
    expect(seeds.some(({ category }) => category === 'Personal')).toBe(true);
    expect(seeds.every(({ priority }) => priority >= 1 && priority <= 10)).toBe(true);
  });
});
