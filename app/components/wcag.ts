/**
 * Human-readable WCAG references for axe rule tags.
 *
 * axe exposes machine tags such as `wcag111` and `wcag2a`. Those are useful for
 * filtering, but they are not meaningful in a review UI. This module turns the
 * numeric tags into success-criterion numbers and, where known, the official
 * short name. Unknown criteria still render as a clean `SC x.y.z` reference.
 */

const SUCCESS_CRITERIA: Record<string, string> = {
  "1.1.1": "Non-text Content",
  "1.2.1": "Audio-only and Video-only (Prerecorded)",
  "1.2.2": "Captions (Prerecorded)",
  "1.2.3": "Audio Description or Media Alternative (Prerecorded)",
  "1.2.4": "Captions (Live)",
  "1.2.5": "Audio Description (Prerecorded)",
  "1.3.1": "Info and Relationships",
  "1.3.2": "Meaningful Sequence",
  "1.3.3": "Sensory Characteristics",
  "1.3.4": "Orientation",
  "1.3.5": "Identify Input Purpose",
  "1.4.1": "Use of Color",
  "1.4.2": "Audio Control",
  "1.4.3": "Contrast (Minimum)",
  "1.4.4": "Resize Text",
  "1.4.5": "Images of Text",
  "1.4.10": "Reflow",
  "1.4.11": "Non-text Contrast",
  "1.4.12": "Text Spacing",
  "1.4.13": "Content on Hover or Focus",
  "2.1.1": "Keyboard",
  "2.1.2": "No Keyboard Trap",
  "2.1.4": "Character Key Shortcuts",
  "2.2.1": "Timing Adjustable",
  "2.2.2": "Pause, Stop, Hide",
  "2.3.1": "Three Flashes or Below Threshold",
  "2.4.1": "Bypass Blocks",
  "2.4.2": "Page Titled",
  "2.4.3": "Focus Order",
  "2.4.4": "Link Purpose (In Context)",
  "2.4.5": "Multiple Ways",
  "2.4.6": "Headings and Labels",
  "2.4.7": "Focus Visible",
  "2.4.11": "Focus Not Obscured (Minimum)",
  "2.4.12": "Focus Not Obscured (Enhanced)",
  "2.4.13": "Focus Appearance",
  "2.5.1": "Pointer Gestures",
  "2.5.2": "Pointer Cancellation",
  "2.5.3": "Label in Name",
  "2.5.4": "Motion Actuation",
  "2.5.7": "Dragging Movements",
  "2.5.8": "Target Size (Minimum)",
  "3.1.1": "Language of Page",
  "3.1.2": "Language of Parts",
  "3.2.1": "On Focus",
  "3.2.2": "On Input",
  "3.2.3": "Consistent Navigation",
  "3.2.4": "Consistent Identification",
  "3.2.6": "Consistent Help",
  "3.3.1": "Error Identification",
  "3.3.2": "Labels or Instructions",
  "3.3.3": "Error Suggestion",
  "3.3.4": "Error Prevention (Legal, Financial, Data)",
  "3.3.7": "Redundant Entry",
  "3.3.8": "Accessible Authentication (Minimum)",
  "3.3.9": "Accessible Authentication (Enhanced)",
  "4.1.2": "Name, Role, Value",
  "4.1.3": "Status Messages",
};

export interface WcagReference {
  criterion: string;
  name?: string;
  levels: string[];
}

function levelsFromTags(tags: readonly string[]): string[] {
  const levels = new Set<string>();
  for (const tag of tags) {
    if (tag === "wcag2a" || tag === "wcag21a" || tag === "wcag22a") levels.add("A");
    if (tag === "wcag2aa" || tag === "wcag21aa" || tag === "wcag22aa") levels.add("AA");
    if (tag === "wcag2aaa" || tag === "wcag21aaa" || tag === "wcag22aaa") levels.add("AAA");
  }
  return [...levels];
}

/**
 * Returns one reference per numeric WCAG tag. Conformance-level tags such as
 * `wcag2a` are folded into the reference instead of being shown as criteria.
 */
export function wcagReferences(tags: readonly string[]): WcagReference[] {
  const levels = levelsFromTags(tags);
  const criteria = new Map<string, WcagReference>();
  for (const tag of tags) {
    const match = /^wcag(\d)(\d)(\d+)$/.exec(tag);
    if (!match) continue;
    const criterion = `${match[1]}.${match[2]}.${match[3]}`;
    if (!criteria.has(criterion)) {
      criteria.set(criterion, {
        criterion,
        ...(SUCCESS_CRITERIA[criterion] ? { name: SUCCESS_CRITERIA[criterion] } : {}),
        levels,
      });
    }
  }
  return [...criteria.values()].sort((left, right) =>
    left.criterion.localeCompare(right.criterion, undefined, { numeric: true })
  );
}

export function formatWcag(tags: readonly string[]): string {
  const references = wcagReferences(tags);
  if (references.length === 0) return "WCAG reference in rule metadata";
  return references
    .map((reference) => {
      const level = reference.levels.length ? ` (${reference.levels.join("/")})` : "";
      return `WCAG ${reference.criterion}${reference.name ? ` · ${reference.name}` : ""}${level}`;
    })
    .join(" • ");
}
