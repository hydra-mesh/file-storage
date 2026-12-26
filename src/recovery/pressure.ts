export interface Reference {
  id: string;
  content: string;
  bytes: number;
  retention: "temporary" | "reproducible" | "owned" | "protected";
  pinned: boolean;
  readers: number;
  released: boolean;
}

function count(n: number) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError("Expected a non-negative safe integer");
  return n;
}

/** Estimate reclaimable bytes. Does not authorize deletion. Invalid references fail closed. */
export function recommend(
  references: readonly Reference[],
  neededBytes: number,
) {
  count(neededBytes);
  const ids = new Set<string>();
  const groups = new Map<string, { bytes: number; eligible: boolean }>();
  for (const ref of references) {
    if (
      typeof ref.id !== "string" ||
      !ref.id ||
      ids.has(ref.id) ||
      typeof ref.content !== "string" ||
      !ref.content
    )
      throw new TypeError("Invalid or duplicate reference");
    ids.add(ref.id);
    const group = groups.get(ref.content) ?? {
      bytes: count(ref.bytes),
      eligible: true,
    };
    if (group.bytes !== ref.bytes)
      throw new Error("Contradictory size for shared contents");
    const expendable =
      ref.retention === "temporary" || ref.retention === "reproducible";
    const idle = count(ref.readers) === 0 && ref.pinned === false;
    group.eligible &&= expendable && idle && ref.released === true;
    groups.set(ref.content, group);
  }

  const candidates: string[] = [];
  let reclaimableBytes = 0;
  for (const [content, group] of groups) {
    if (!group.eligible || reclaimableBytes >= neededBytes) continue;
    candidates.push(content);
    reclaimableBytes = count(reclaimableBytes + group.bytes);
  }
  return {
    candidates,
    reclaimableBytes,
    shortfallBytes: Math.max(0, neededBytes - reclaimableBytes),
  };
}
