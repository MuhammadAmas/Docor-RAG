/**
 * Splits text into overlapping chunks by character count, trying to break on
 * paragraph/sentence boundaries where possible so chunks stay coherent, and
 * NEVER splitting in the middle of a word/token (e.g. an email address,
 * a number, a URL). This is a simplified stand-in for LangChain's
 * RecursiveCharacterTextSplitter, with zero extra dependencies.
 */
export function chunkText(
  text: string,
  chunkSize = 1000,
  overlap = 150,
): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const chunks: string[] = [];

  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(start + chunkSize, cleaned.length);

    // Try to end on a sentence boundary within the last ~100 chars, so we
    // don't cut mid-sentence when we don't have to. Only accept a boundary
    // that still advances past `start` — otherwise small chunkSize/overlap
    // combos can snap to the same period forever.
    if (end < cleaned.length) {
      const lookbackStart = Math.max(start, end - 100);
      const lookback = cleaned.slice(lookbackStart, end);
      const lastPeriod = lookback.lastIndexOf('. ');
      if (lastPeriod !== -1) {
        const candidate = lookbackStart + lastPeriod + 1;
        if (candidate > start) {
          end = candidate;
        }
      }
    }

    // Guard: whatever boundary we landed on (sentence-based or raw length
    // cutoff), never let it fall inside a word/token. If the character at
    // `end` isn't whitespace and we're not at the very end of the text,
    // walk backwards to the nearest preceding whitespace. This is what
    // prevents things like email addresses ("hrd@ePlanetglobal.com") or
    // numbers/URLs from being sliced in half across two chunks.
    if (end < cleaned.length && cleaned[end] !== ' ') {
      const boundary = cleaned.lastIndexOf(' ', end);
      if (boundary > start) {
        end = boundary;
      }
      // If no whitespace exists between start and end (one giant token),
      // we fall through and cut at the raw length as a last resort —
      // better than an infinite loop, and rare in real-world text.
    }

    // Hard progress guarantee: never emit a zero-width advance.
    if (end <= start) {
      end = Math.min(start + chunkSize, cleaned.length);
    }

    // If we stopped immediately before an email/URL (common after "hotline –"),
    // pull that token into this chunk. Otherwise the preceding sentence ranks
    // highly for "hotline" queries while the address lives only on the next chunk.
    if (end < cleaned.length) {
      const tail = cleaned.slice(end, end + 80);
      const emailMatch = tail.match(/^[\s–\-:]*([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
      if (emailMatch) {
        end = end + emailMatch[0].length;
      }
    }

    const chunk = cleaned.slice(start, end).trim();
    if (chunk.length > 0) chunks.push(chunk);

    if (end >= cleaned.length) break;

    // Advance with overlap, but never move start backwards relative to the
    // previous start (would loop), and never begin mid-token.
    let nextStart = end - overlap;
    if (nextStart <= start) {
      nextStart = end;
    }
    if (nextStart < 0) nextStart = 0;

    // If overlap landed inside a token, walk back to the start of that
    // token so the full email/number/URL is included in the next chunk
    // instead of appearing truncated at its head.
    if (nextStart > 0 && cleaned[nextStart] !== ' ') {
      const prevBoundary = cleaned.lastIndexOf(' ', nextStart);
      if (prevBoundary >= start && prevBoundary < end) {
        nextStart = prevBoundary + 1;
      } else {
        // No safe whitespace behind us inside this window — skip forward
        // to the next token boundary instead (still avoid a mid-token start).
        const nextBoundary = cleaned.indexOf(' ', nextStart);
        if (nextBoundary !== -1 && nextBoundary < end) {
          nextStart = nextBoundary + 1;
        } else {
          nextStart = end;
        }
      }
    }

    start = nextStart;
  }

  return chunks;
}
