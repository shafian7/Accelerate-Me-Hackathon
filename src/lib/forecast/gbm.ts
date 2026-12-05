/**
 * Small gradient-boosted regression trees (squared loss), the same family as
 * LightGBM/XGBoost, written in TypeScript so it runs inside the app. Suited to
 * the data sizes here (hundreds to a few thousand daily rows).
 */

export interface GbmOptions {
  trees: number;
  depth: number;
  learningRate: number;
  minLeaf: number;
  subsample: number;
  seed: number;
}

export const DEFAULT_GBM: GbmOptions = { trees: 250, depth: 3, learningRate: 0.05, minLeaf: 6, subsample: 0.8, seed: 1 };

type Node = { leaf: true; value: number } | { leaf: false; feature: number; threshold: number; left: Node; right: Node };

export interface GbmModel {
  base: number;
  trees: Node[];
  learningRate: number;
  /** Total squared-error reduction per feature (feature importance). */
  gain: number[];
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function fitGbm(X: number[][], y: number[], opts: GbmOptions = DEFAULT_GBM): GbmModel {
  const n = X.length;
  const f = X[0]?.length ?? 0;
  const base = y.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const pred = new Array(n).fill(base);
  const gain = new Array(f).fill(0);
  const rand = rng(opts.seed);
  // Pre-sort row indices by each feature once; nodes filter these lists.
  const sorted = Array.from({ length: f }, (_, j) => [...Array(n).keys()].sort((a, b) => X[a][j] - X[b][j]));
  const trees: Node[] = [];
  const resid = new Float64Array(n);
  const inNode = new Uint8Array(n);

  for (let t = 0; t < opts.trees; t++) {
    for (let i = 0; i < n; i++) resid[i] = y[i] - pred[i];
    const rows: number[] = [];
    for (let i = 0; i < n; i++) if (rand() < opts.subsample) rows.push(i);
    const tree = build(rows, 0);
    trees.push(tree);
    for (let i = 0; i < n; i++) pred[i] += opts.learningRate * predictNode(tree, X[i]);
  }
  return { base, trees, learningRate: opts.learningRate, gain };

  function build(rows: number[], depth: number): Node {
    let sum = 0;
    for (const i of rows) sum += resid[i];
    const value = rows.length ? sum / rows.length : 0;
    if (depth >= opts.depth || rows.length < opts.minLeaf * 2) return { leaf: true, value };
    for (const i of rows) inNode[i] = 1;
    let best = { gain: 1e-9, feature: -1, threshold: 0 };
    const parent = (sum * sum) / rows.length;
    for (let j = 0; j < f; j++) {
      let nl = 0;
      let sl = 0;
      const order = sorted[j];
      let prev: number | null = null;
      for (let k = 0; k < order.length; k++) {
        const i = order[k];
        if (!inNode[i]) continue;
        const x = X[i][j];
        if (prev !== null && x !== X[prev][j] && nl >= opts.minLeaf && rows.length - nl >= opts.minLeaf) {
          const nr = rows.length - nl;
          const sr = sum - sl;
          const g = (sl * sl) / nl + (sr * sr) / nr - parent;
          if (g > best.gain) best = { gain: g, feature: j, threshold: (x + X[prev][j]) / 2 };
        }
        nl++;
        sl += resid[i];
        prev = i;
      }
    }
    for (const i of rows) inNode[i] = 0;
    if (best.feature < 0) return { leaf: true, value };
    gain[best.feature] += best.gain;
    const left = rows.filter((i) => X[i][best.feature] < best.threshold);
    const right = rows.filter((i) => X[i][best.feature] >= best.threshold);
    return { leaf: false, feature: best.feature, threshold: best.threshold, left: build(left, depth + 1), right: build(right, depth + 1) };
  }
}

function predictNode(node: Node, x: number[]): number {
  let cur = node;
  while (!cur.leaf) cur = x[cur.feature] < cur.threshold ? cur.left : cur.right;
  return cur.value;
}

export function predictGbm(model: GbmModel, x: number[]): number {
  let p = model.base;
  for (const t of model.trees) p += model.learningRate * predictNode(t, x);
  return p;
}
