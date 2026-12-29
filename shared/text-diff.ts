export interface DiffOperation {
  kind: "context" | "added" | "removed";
  beforeIndex: number | null;
  afterIndex: number | null;
}

export function diffSequences<T>(
  before: readonly T[],
  after: readonly T[],
  equals: (left: T, right: T) => boolean = Object.is,
): DiffOperation[] {
  const beforeLength = before.length;
  const afterLength = after.length;
  const max = beforeLength + afterLength;
  const offset = max;
  const furthest = new Array<number>(2 * max + 3).fill(0);
  const trace: number[][] = [];
  let depth = 0;

  outer: for (let distance = 0; distance <= max; distance += 1) {
    trace.push(furthest.slice());
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const index = offset + diagonal;
      let x: number;
      if (
        diagonal === -distance ||
        (diagonal !== distance && furthest[index - 1]! < furthest[index + 1]!)
      ) {
        x = furthest[index + 1]!;
      } else {
        x = furthest[index - 1]! + 1;
      }
      let y = x - diagonal;
      while (
        x < beforeLength &&
        y < afterLength &&
        equals(before[x]!, after[y]!)
      ) {
        x += 1;
        y += 1;
      }
      furthest[index] = x;
      if (x >= beforeLength && y >= afterLength) {
        depth = distance;
        break outer;
      }
    }
  }

  const reversed: DiffOperation[] = [];
  let x = beforeLength;
  let y = afterLength;
  for (let distance = depth; distance > 0; distance -= 1) {
    const previous = trace[distance]!;
    const diagonal = x - y;
    const index = offset + diagonal;
    let previousDiagonal: number;
    if (
      diagonal === -distance ||
      (diagonal !== distance && previous[index - 1]! < previous[index + 1]!)
    ) {
      previousDiagonal = diagonal + 1;
    } else {
      previousDiagonal = diagonal - 1;
    }
    const previousX = previous[offset + previousDiagonal]!;
    const previousY = previousX - previousDiagonal;
    while (x > previousX && y > previousY) {
      reversed.push({
        kind: "context",
        beforeIndex: x - 1,
        afterIndex: y - 1,
      });
      x -= 1;
      y -= 1;
    }
    if (x === previousX) {
      reversed.push({
        kind: "added",
        beforeIndex: null,
        afterIndex: y - 1,
      });
      y -= 1;
    } else {
      reversed.push({
        kind: "removed",
        beforeIndex: x - 1,
        afterIndex: null,
      });
      x -= 1;
    }
  }
  while (x > 0 && y > 0 && equals(before[x - 1]!, after[y - 1]!)) {
    reversed.push({
      kind: "context",
      beforeIndex: x - 1,
      afterIndex: y - 1,
    });
    x -= 1;
    y -= 1;
  }
  while (x > 0) {
    reversed.push({
      kind: "removed",
      beforeIndex: x - 1,
      afterIndex: null,
    });
    x -= 1;
  }
  while (y > 0) {
    reversed.push({
      kind: "added",
      beforeIndex: null,
      afterIndex: y - 1,
    });
    y -= 1;
  }
  return reversed.reverse();
}
