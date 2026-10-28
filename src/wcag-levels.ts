/**
 * WCAG conformance levels and the axe-core rule tags that implement them.
 *
 * Higher levels are strict supersets: AA includes every A rule, AAA includes
 * every AA rule. `wcag22aa` carries the WCAG 2.2 additions (target size), so
 * selecting AA evaluates the current W3C Recommendation rather than 2.1 only.
 */
export type ConformanceLevel = 'A' | 'AA' | 'AAA';

export const CONFORMANCE_LEVELS: readonly ConformanceLevel[] = ['A', 'AA', 'AAA'];

const TAGS_BY_LEVEL: Record<ConformanceLevel, readonly string[]> = {
  A: ['wcag2a', 'wcag21a'],
  AA: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
  AAA: ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
};

export function isConformanceLevel(value: unknown): value is ConformanceLevel {
  return value === 'A' || value === 'AA' || value === 'AAA';
}

/** Returns a fresh array so callers cannot mutate the shared tag table. */
export function tagsForLevel(level: ConformanceLevel): string[] {
  return [...TAGS_BY_LEVEL[level]];
}

export function conformanceLabel(level: ConformanceLevel): string {
  return `WCAG 2.2 ${level}`;
}
