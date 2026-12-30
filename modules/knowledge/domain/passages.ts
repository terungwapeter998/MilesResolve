// Cuts a text or Markdown document into the pieces search returns. Positions are code points in the text as stored, so the
// database can check that every passage really is that part of the document. No I/O.
export const MAX_PASSAGE = 1200;
/** The most the database takes. A table or list longer than this has to be cut, and is cut between its lines. */
export const MAX_STORED = 32_000;

export interface Passage { heading: string; start: number; end: number; text: string }

const HEADING = /^(#{1,6})\s+(.*\S)\s*$/;
const STRUCTURED = /^\s*(\||[-*+]\s|\d+[.)]\s)/; // a table row or list item: cut apart, it loses its header or its lead-in

interface Block { heading: string; start: number; end: number; whole: boolean }

export function passages(document: string): Passage[] {
  const points = [...document];
  const headings: string[] = [];
  const blocks: Block[] = [];
  let open: Block | undefined, at = 0;
  for (const line of document.split("\n")) {
    const length = [...line].length, bare = line.replace(/\r$/, "");
    const heading = HEADING.exec(bare);
    if (heading) {
      headings.length = heading[1]!.length - 1;
      headings.push(heading[2]!);
      open = undefined;
    } else if (bare.trim() === "") {
      open = undefined;
    } else {
      const start = at + (length - [...line.trimStart()].length), end = at + [...line.trimEnd()].length;
      if (open) { open.end = end; open.whole &&= STRUCTURED.test(bare); }
      else blocks.push(open = { heading: headings.filter(Boolean).join(" > "), start, end, whole: STRUCTURED.test(bare) });
    }
    at += length + 1;
  }

  // Neighbours under one heading stay together while they fit, so a rule travels with its exception.
  const joined: Block[] = [];
  for (const block of blocks) {
    const last = joined.at(-1);
    if (last && last.heading === block.heading && block.end - last.start <= MAX_PASSAGE) { last.end = block.end; last.whole &&= block.whole; }
    else joined.push({ ...block });
  }
  const cut = (block: Block) => {
    if (block.end - block.start <= MAX_PASSAGE) return [block];
    if (!block.whole) return sentences(points, block);
    return block.end - block.start <= MAX_STORED ? [block] : lines(points, block);
  };
  return joined.flatMap(cut)
    .map(({ heading, start, end }) => ({ heading, start, end, text: points.slice(start, end).join("") }));
}

/** A table or list too long to store, cut at the last line end that fits. A single line that long is cut like prose. */
function lines(points: string[], block: Block): Block[] {
  const out: Block[] = [];
  let from = block.start;
  while (block.end - from > MAX_STORED) {
    let at = from + MAX_STORED;
    while (at > from && points[at] !== "\n") at--;
    if (at === from) return [...out, ...sentences(points, { ...block, start: from })];
    let end = at;
    while (/\s/.test(points[end - 1]!)) end--;
    out.push({ ...block, start: from, end });
    from = at;
    while (from < block.end && /\s/.test(points[from]!)) from++;
  }
  if (from < block.end) out.push({ ...block, start: from });
  return out;
}

/** Long prose, cut at the last sentence end that fits, or failing that the last space. */
function sentences(points: string[], block: Block): Block[] {
  const out: Block[] = [];
  let from = block.start;
  while (block.end - from > MAX_PASSAGE) {
    let sentence = 0, space = 0;
    for (let i = from + 1; i <= from + MAX_PASSAGE; i++) {
      if (!/\s/.test(points[i]!)) continue;
      space = i;
      if (/[.!?。؟]/.test(points[i - 1]!)) sentence = i;
    }
    const cut = sentence || space || from + MAX_PASSAGE;
    let end = cut;
    while (/\s/.test(points[end - 1]!)) end--;
    out.push({ ...block, start: from, end });
    from = cut;
    while (from < block.end && /\s/.test(points[from]!)) from++;
  }
  if (from < block.end) out.push({ ...block, start: from });
  return out;
}
