/** Binary min-heap of grid cells by value; ties by index, so the flood is deterministic. */
export class CellHeap {
  private cells: number[] = [];
  // Constructor parameter properties in Forge, spelled out here (this repo
  // allows only erasable TypeScript syntax: Node type stripping).
  private readonly value: ArrayLike<number>;
  constructor(value: ArrayLike<number>) {
    this.value = value;
  }
  get size(): number {
    return this.cells.length;
  }
  private less(a: number, b: number): boolean {
    const [va, vb] = [this.value[a]!, this.value[b]!];
    return va < vb || (va === vb && a < b);
  }
  push(cell: number): void {
    const cells = this.cells;
    cells.push(cell);
    for (let index = cells.length - 1; index > 0;) {
      const parent = (index - 1) >> 1;
      if (!this.less(cells[index]!, cells[parent]!)) break;
      [cells[index], cells[parent]] = [cells[parent]!, cells[index]!];
      index = parent;
    }
  }
  pop(): number {
    const cells = this.cells;
    const top = cells[0]!;
    const last = cells.pop()!;
    if (cells.length > 0) {
      cells[0] = last;
      for (let index = 0; ;) {
        const [left, right] = [2 * index + 1, 2 * index + 2];
        let smallest = index;
        if (left < cells.length && this.less(cells[left]!, cells[smallest]!)) smallest = left;
        if (right < cells.length && this.less(cells[right]!, cells[smallest]!)) smallest = right;
        if (smallest === index) break;
        [cells[index], cells[smallest]] = [cells[smallest]!, cells[index]!];
        index = smallest;
      }
    }
    return top;
  }
}
