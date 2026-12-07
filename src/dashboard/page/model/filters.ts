// The model and project filters. Each function returns new arrays and leaves its input alone, so a change is a new value.

export function allOn(n: number) {
  return Array.from({ length: n }, () => true);
}

export function toggleRow(on: readonly boolean[], i: number) {
  return on.map((v, k) => (k === i ? !v : v));
}

//Show only row i. Doing it again on the only active row turns everything back on.
export function showOnly(on: readonly boolean[], i: number) {
  const alreadyOnly = on.every((v, k) => v === (k === i));
  return on.map((_, k) => alreadyOnly || k === i);
}
