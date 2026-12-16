export type Category = 'General' | 'Projects' | 'Computer science' | 'Mathematics' | 'Reading' | 'Personal';
export type NoteColor = 'yellow' | 'pink' | 'green' | 'blue' | 'purple';
export type BucketColor = NoteColor | 'peach';

export interface Idea {
  id: string;
  text: string;
  context: string;
  category: Category;
  priority: number;
  color: NoteColor;
  created_at: string;
  reviewed_at: string | null;
}

/** Discard cleared or manually restored pops. Keep the matching entry until undo succeeds. */
export function latestPop(history: Pick<Idea, 'id' | 'reviewed_at'>[], reviewed: Idea[]) {
  while (history.length) {
    const last = history[history.length - 1];
    const idea = reviewed.find(i => i.id === last.id && i.reviewed_at === last.reviewed_at);
    if (idea) return idea;
    history.pop();
  }
}

export const categories: Category[] = ['General', 'Projects', 'Computer science', 'Mathematics', 'Reading', 'Personal'];
export const colors: NoteColor[] = ['yellow', 'pink', 'green', 'blue', 'purple'];
export const bucketColors: Record<Category, BucketColor> = {
  General: 'yellow', Projects: 'pink', 'Computer science': 'blue', Mathematics: 'purple', Reading: 'peach', Personal: 'green',
};

export function availableCategory(category: Category, buckets: Category[]): Category {
  return buckets.includes(category) ? category : 'General';
}

export const DAY_MS = 86400000;

export const BOOST_MS = 2 * DAY_MS;
const AGING_DAYS = [2, 6, 14, 30, 62];

export function hasFreshBoost(idea: Idea, now: number): boolean {
  const elapsed = now - Date.parse(idea.created_at);
  return idea.priority >= 9 && elapsed >= 0 && elapsed < BOOST_MS;
}

/** Score from the original capture date, including notes saved before capped aging. */
export function effectivePriority(idea: Idea, now = Date.now()): number {
  if (hasFreshBoost(idea, now)) return idea.priority;
  const age = Math.max(0, Math.floor(now / DAY_MS) - Math.floor(Date.parse(idea.created_at) / DAY_MS));
  const daysAtTen = age - (10 - idea.priority);
  if (daysAtTen < 0) return idea.priority + age;
  let points = 10;
  for (const threshold of AGING_DAYS) {
    if (daysAtTen < threshold) break;
    points++;
  }
  return points;
}

/** The temporary boost changes order only, never the displayed points or saved priority. */
export function rankingPriority(idea: Idea, now: number): number {
  return hasFreshBoost(idea, now) ? idea.priority + 5 : effectivePriority(idea, now);
}

/** Ties depend on the entire group, so a pairwise comparator alone can't alternate ages. */
export function orderIdeas(ideas: Idea[], now = Date.now()): Idea[] {
  const ranked = ideas.map(idea => ({
    idea, points: rankingPriority(idea, now), created: Date.parse(idea.created_at),
  }));
  ranked.sort((a, b) => b.points - a.points || b.idea.priority - a.idea.priority ||
    b.created - a.created || a.idea.id.localeCompare(b.idea.id));

  const ordered: Idea[] = [];
  for (let start = 0; start < ranked.length;) {
    const { points, idea } = ranked[start];
    let end = start + 1;
    while (end < ranked.length && ranked[end].points === points && ranked[end].idea.priority === idea.priority) end++;
    for (let newest = start, oldest = end - 1; newest <= oldest; newest++, oldest--) {
      ordered.push(ranked[newest].idea);
      if (newest !== oldest) ordered.push(ranked[oldest].idea);
    }
    start = end;
  }
  return ordered;
}

/** Keep the current order between pops so an alternating group doesn't restart at newest. */
export class PriorityQueue {
  private entries: Idea[];
  private dirty = true;
  private readonly now: number;

  constructor(ideas: Idea[] = [], now = Date.now()) {
    this.entries = [...ideas];
    this.now = now;
  }

  get size(): number { return this.entries.length; }

  push(idea: Idea) {
    this.entries.push(idea);
    this.dirty = true;
  }

  peek(): Idea | undefined {
    if (this.dirty) {
      this.entries = orderIdeas(this.entries, this.now).reverse();
      this.dirty = false;
    }
    return this.entries.at(-1);
  }

  pop(): Idea | undefined {
    this.peek();
    return this.entries.pop();
  }
}

const categoryKeywords: [Category, RegExp][] = [
  ['Mathematics', /\b(math|mathematics|calculus|algebra|theorem|geometry|probability|integral|derivative|proof)\b/i],
  ['Computer science', /\b(computer science|code|coding|python|javascript|typescript|database|algorithm|algorithms|programming|compiler|software)\b/i],
  ['Projects', /\b(project|projects|prototype|app|website|startup|side project|build)\b/i],
  ['Reading', /\b(read|reading|book|books|novel|article|essay|literature)\b/i],
  ['Personal', /\b(personal|family|friend|friends|health|exercise|workout|journal|holiday|vacation|birthday)\b/i],
];

export function inferCategory(text: string): Category {
  return categoryKeywords.find(([, keywords]) => keywords.test(text))?.[0] ?? 'General';
}

export function isCancelledCapture(text: string): boolean {
  return text.trim().split(/\s+/).at(-1)?.toLowerCase() === 'cancel';
}

export function createIdea(input: {
  text: string;
  context?: string;
  category?: Category;
  priority?: number;
  color?: NoteColor;
}, now = Date.now()): Idea {
  const text = input.text.trim();
  const context = (input.context ?? '').trim();
  const category = input.category ?? inferCategory(text);
  const priority = input.priority ?? 5;
  const color = input.color ?? 'yellow';
  if (!text || text.length > 2000) throw new Error('Idea text must contain 1–2000 characters.');
  if (context.length > 4000) throw new Error('Context must contain at most 4000 characters.');
  if (!Number.isInteger(priority) || priority < 1 || priority > 10) throw new Error('Priority must be an integer from 1 to 10.');
  if (!categories.includes(category)) throw new Error('Choose a valid category.');
  if (!colors.includes(color)) throw new Error('Choose a valid note color.');
  return { id: crypto.randomUUID(), text, context, category, priority, color, created_at: new Date(now).toISOString(), reviewed_at: null };
}

export function seedIdeas(now = Date.now()): Idea[] {
  const examples: Parameters<typeof createIdea>[0][] = [
    { text: 'Why does the quadratic formula work?', context: 'Try deriving it by completing the square, then sketch what the discriminant tells us.', category: 'Mathematics', priority: 7, color: 'yellow' },
    { text: 'Build a tiny neighborhood book exchange', context: 'Start with a simple page where neighbors can list books they are happy to lend.', category: 'Projects', priority: 6, color: 'pink' },
    { text: 'Call Grandma this weekend', context: 'Ask about the garden and the old family photos.', category: 'Personal', priority: 8, color: 'green' },
    { text: 'Understand how database indexes work', context: 'Compare a full table scan with a B-tree lookup using a small example.', category: 'Computer science', priority: 6, color: 'blue' },
    { text: 'Read a chapter before bed', context: 'Leave the phone in another room and keep the book on the nightstand.', category: 'Reading', priority: 4, color: 'purple' },
    { text: 'Make a playlist for rainy walks', context: '', category: 'General', priority: 3, color: 'yellow' },
    { text: 'Try a Sunday meal prep routine', context: 'Pick two easy lunches and write a short shopping list.', category: 'Personal', priority: 5, color: 'pink' },
  ];
  return examples.map((example, index) => createIdea(example, now - index * 12 * 60 * 60 * 1000));
}
