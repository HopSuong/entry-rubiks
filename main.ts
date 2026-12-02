// Tuyul Cube — a two-phase Rubik's Cube solver for make.fun's rubiks-cube-solver-01.
//
// Herbert Kociemba's two-phase algorithm, implemented from scratch here: phase 1
// brings the cube into the subgroup <U, D, R2, F2, L2, B2> (oriented corners and
// edges, slice edges in the middle layer), phase 2 finishes inside it. The house
// baseline stops at the first solution of at most 22 moves; this solver keeps
// searching for shorter ones until a fixed node budget is spent, so it answers
// every cube with the shortest solution the budget finds. The budget is a node
// count, never the clock, so two runs write the same bytes.
//
// Usage (as the grader runs it): node /bot/main.ts — reads /input/<id>/cube.txt,
// writes /output/<id>/solution.txt. Locally: MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U=0 R=1 F=2 D=3 L=4 B=5. Corners URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5
// DBL=6 DRB=7. Edges UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10
// BR=11. A move number is face*3+power (power 0 quarter, 1 half, 2 counter).
const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// The six face turns. turn.cp[to] is the position the cubie now at `to` came from;
// turn.co[to] the twist it picks up on the way (likewise ep/eo for the edges).
const TURNS = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions of each corner / edge in Kociemba's 54-letter string
// (faces U R F D L B, nine facelets each, read row by row from outside).
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  // One quarter turn of face f.
  turnFace(f) {
    const t = TURNS[f];
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 8; i++) { cp[i] = this.cp[t.cp[i]]; co[i] = (this.co[t.cp[i]] + t.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { ep[i] = this.ep[t.ep[i]]; eo[i] = (this.eo[t.ep[i]] + t.eo[i]) % 2; }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }
  // Move number m: face (m/3) turned (m%3)+1 quarter turns.
  turn(m) {
    const f = (m / 3) | 0;
    for (let k = 0; k <= m % 3; k++) this.turnFace(f);
    return this;
  }
  apply(moves) { for (const m of moves) this.turn(m); return this; }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === s[CORNER_FACELET[i][(ori + 1) % 3]] && cc[2] === s[CORNER_FACELET[i][(ori + 2) % 3]]);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

// ---------------------------------------------------------------- coordinates
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const cnk = (n, k) => {
  if (n < k || k < 0) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = s * (n - i) / (i + 1);
  return Math.round(s);
};
const rotateLeft = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotateRight = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

// Index of the permutation of cubies [start..end] within the corners (isCorner)
// or the edges: combination index * (n+1)! + permutation index. fromEnd counts the
// combination from the far end (used for the slice edges, whose home is last).
function permGet(perm, isCorner, start, end, fromEnd) {
  const n = end - start, maxAll = isCorner ? 7 : 11, maxB = factorial(n + 1);
  const our = new Array(n + 1).fill(-1);
  let a = 0, x = 0;
  if (fromEnd) {
    for (let j = maxAll; j >= 0; j--) {
      if (start <= perm[j] && perm[j] <= end) { a += cnk(maxAll - j, x + 1); our[n - x] = perm[j]; x++; }
    }
  } else {
    for (let j = 0; j <= maxAll; j++) {
      if (start <= perm[j] && perm[j] <= end) { a += cnk(j, x + 1); our[x] = perm[j]; x++; }
    }
  }
  let b = 0;
  for (let j = n; j >= 0; j--) {
    let k = 0;
    while (our[j] !== start + j) { rotateLeft(our, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return a * maxB + b;
}
function permSet(perm, isCorner, start, end, index, fromEnd) {
  const n = end - start, maxAll = isCorner ? 7 : 11, maxB = factorial(n + 1);
  const our = [];
  for (let i = 0; i <= n; i++) our[i] = i + start;
  let b = index % maxB, a = (index / maxB) | 0;
  for (let i = 0; i <= maxAll; i++) perm[i] = -1;
  for (let j = 1; j <= n; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k > 0) { rotateRight(our, 0, j); k--; }
  }
  let x = n;
  if (fromEnd) {
    for (let j = 0; j <= maxAll; j++) {
      const c = cnk(maxAll - j, x + 1);
      if (a - c >= 0) { perm[j] = our[n - x]; a -= c; x--; }
    }
  } else {
    for (let j = maxAll; j >= 0; j--) {
      const c = cnk(j, x + 1);
      if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; }
    }
  }
  // Cubies outside the range stay -1: the move tables and the merge step only
  // ever read the range cubies, and the merge step relies on -1 to tell the
  // two three-edge coordinates apart. (Filling them in here once corrupted
  // the merge table and made the search return non-solutions.)
}

// Corner orientation as a base-3 number over the first seven corners (the
// eighth follows from the twist sum); edge orientation likewise base-2.
const twistGet = (c) => { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; };
const twistSet = (c, v) => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; v = (v / 3) | 0; parity += c.co[i]; }
  c.co[7] = (3 - (parity % 3)) % 3;
};
const flipGet = (c) => { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i]; return v; };
const flipSet = (c, v) => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; v = (v / 2) | 0; parity += c.eo[i]; }
  c.eo[11] = (2 - (parity % 2)) % 2;
};
const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// The seven coordinates: phase 1 uses twist (2187), flip (2048) and the slice
// (495, the combination part of FRtoBR); phase 2 uses URFtoDLF (20160),
// URtoDF (20160) and the slice-edge permutation (24, the remainder of FRtoBR).
const COORDS = {
  twist: { size: 2187, get: (c) => twistGet(c), set: (c, i) => twistSet(c, i) },
  flip: { size: 2048, get: (c) => flipGet(c), set: (c, i) => flipSet(c, i) },
  FRtoBR: { size: 11880, get: (c) => permGet(c.ep, false, 8, 11, true), set: (c, i) => permSet(c.ep, false, 8, 11, i, true) },
  URFtoDLF: { size: 20160, get: (c) => permGet(c.cp, true, 0, 5, false), set: (c, i) => permSet(c.cp, true, 0, 5, i, false) },
  URtoDF: { size: 20160, get: (c) => permGet(c.ep, false, 0, 5, false), set: (c, i) => permSet(c.ep, false, 0, 5, i, false) },
  URtoUL: { size: 1320, get: (c) => permGet(c.ep, false, 0, 2, false), set: (c, i) => permSet(c.ep, false, 0, 2, i, false) },
  UBtoDF: { size: 1320, get: (c) => permGet(c.ep, false, 3, 5, false), set: (c, i) => permSet(c.ep, false, 3, 5, i, false) },
};

// ---------------------------------------------------------------- tables
// Phase 2's moves: quarter turns of U and D, half turns of every face.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// Moves allowed after a move of face f: no face twice running, opposite faces
// only in the order U D, R L, F B (so no U D U either).
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return out;
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)));
// A quarter turn flips corner parity; a half turn does not.
const parityAfter = (parity, m) => (m % 3 === 1 ? parity : 1 - parity);

const T = {};
function moveTable(name) {
  const { size, get, set } = COORDS[name];
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let i = 0; i < size; i++) {
    set(cube, i);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) { cube.turnFace(f); table[i * 18 + f * 3 + k] = get(cube); }
      cube.turnFace(f);
    }
  }
  return table;
}
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = [0];
  for (let head = 0; head < queue.length; head++) {
    const d = table[queue[head]] + 1;
    for (const m of moves) {
      const j = next(queue[head], m);
      if (table[j] === 255) { table[j] = d; queue.push(j); }
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return;
  T.twist = moveTable('twist');
  T.flip = moveTable('flip');
  T.FRtoBR = moveTable('FRtoBR');
  T.URFtoDLF = moveTable('URFtoDLF');
  T.URtoDF = moveTable('URtoDF');
  T.URtoUL = moveTable('URtoUL');
  T.UBtoDF = moveTable('UBtoDF');
  // merge[urtoul * 336 + ubtodf]: after phase 1 the two three-edge coordinates
  // (each under 336 there) combine into the six-edge URtoDF coordinate.
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORDS.URtoUL.set(a, x);
      COORDS.UBtoDF.set(b, y);
      // The two three-edge coordinates place their edges independently, so
      // they can claim the same position; that (x, y) pair names no real
      // cube, and reading its six-edge coordinate would hang. Mark it -1.
      // A real phase-1 state never lands on one, so the search never reads it.
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { v = -1; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORDS.URtoDF.get(b);
    }
  }
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  // Phase-1 pruning: how far (flip, slice) and (twist, slice) each sit from the subgroup.
  T.sliceFlip = pruningTable(495 * 2048, all18, (i, m) => {
    const slice = i % 495, flip = (i / 495) | 0;
    return T.flip[flip * 18 + m] * 495 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceTwist = pruningTable(495 * 2187, all18, (i, m) => {
    const slice = i % 495, twist = (i / 495) | 0;
    return T.twist[twist * 18 + m] * 495 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase-2 pruning: how far (URtoDF, slice-perm, parity) and (URFtoDLF,
  // slice-perm, parity) each sit from solved, inside phase 2's moves.
  T.sliceURtoDFParity = pruningTable(24 * 20160 * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % 24, c = ((i / 2 / 24) | 0);
    return (T.URtoDF[c * 18 + m] * 24 + T.FRtoBR[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.sliceURFtoDLFParity = pruningTable(24 * 20160 * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % 24, c = ((i / 2 / 24) | 0);
    return (T.URFtoDLF[c * 18 + m] * 24 + T.FRtoBR[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.ready = true;
}

export { Cube, COORDS, T, initTables, moveName, MOVES2, NEXT1, NEXT2, parityAfter };

// ---------------------------------------------------------------- search
// Iterative deepening on the phase-1 depth (at most 12 moves reach the
// subgroup). For every phase-1 solution the search runs a phase-2 search for
// the shortest finish, and it keeps going until the node budget is spent, so
// the answer is the shortest solution the budget finds. Nodes are counted,
// never the clock, so two runs write the same bytes.
import { pathToFileURL } from 'node:url';
const NODES_PER_CUBE = Number(process.env.RUB_NODES || 10000000);
let spent = 0, stop = false, bestLen = 23, best = [];
let path = new Array(32).fill(0);
let twist0 = 0, flip0 = 0, slice0 = 0, urftodlf0 = 0, frtobr0 = 0, urtoul0 = 0, ubtodf0 = 0, parity0 = 0;

const dist1 = (twist, flip, slice) => Math.max(T.sliceFlip[flip * 495 + slice], T.sliceTwist[twist * 495 + slice]);
const dist2 = (urtodf, urftodlf, frtobr, parity) => Math.max(T.sliceURtoDFParity[(urtodf * 24 + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(urftodlf * 24 + frtobr) * 2 + parity]);

function phase2(base, depth, togo, urtodf, urftodlf, frtobr, parity, last) {
  if (stop) return false;
  if (++spent > NODES_PER_CUBE) { stop = true; return false; }
  if (togo === 0) return urtodf === 0 && urftodlf === 0 && frtobr === 0 && parity === 0;
  if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
  for (const m of NEXT2[last]) {
    path[base + depth] = m;
    if (phase2(base, depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], parityAfter(parity, m), (m / 3) | 0)) return true;
    if (stop) return false;
  }
  return false;
}

function startPhase2(d1) {
  let urftodlf = urftodlf0, frtobr = frtobr0, urtoul = urtoul0, ubtodf = ubtodf0, parity = parity0;
  for (let i = 0; i < d1; i++) {
    const m = path[i];
    urftodlf = T.URFtoDLF[urftodlf * 18 + m];
    frtobr = T.FRtoBR[frtobr * 18 + m];
    urtoul = T.URtoUL[urtoul * 18 + m];
    ubtodf = T.UBtoDF[ubtodf * 18 + m];
    parity = parityAfter(parity, m);
  }
  const urtodf = T.merge[urtoul * 336 + ubtodf];
  if (urtodf < 0) return;
  const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
  for (let d2 = dist2(urtodf, urftodlf, frtobr, parity); d1 + d2 < bestLen; d2++) {
    if (phase2(d1, 0, d2, urtodf, urftodlf, frtobr, parity, last)) {
      bestLen = d1 + d2;
      best = path.slice(0, bestLen);
      return;
    }
    if (stop) return;
  }
}

function phase1(depth, togo, twist, flip, slice, last) {
  if (stop) return;
  if (++spent > NODES_PER_CUBE) { stop = true; return; }
  if (togo === 0) {
    // Only a state actually inside the subgroup starts phase 2, and the
    // phase-1 part must end on a move phase 2 cannot make, so each solution
    // is counted once at its canonical split.
    if (dist1(twist, flip, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
    return;
  }
  if (dist1(twist, flip, slice) > togo) return;
  for (const m of NEXT1[last]) {
    path[depth] = m;
    phase1(depth + 1, togo - 1, T.twist[twist * 18 + m], T.flip[flip * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
    if (stop) return;
  }
}

function solveCube(cube) {
  twist0 = COORDS.twist.get(cube);
  flip0 = COORDS.flip.get(cube);
  slice0 = (COORDS.FRtoBR.get(cube) / 24) | 0;
  urftodlf0 = COORDS.URFtoDLF.get(cube);
  frtobr0 = COORDS.FRtoBR.get(cube);
  urtoul0 = COORDS.URtoUL.get(cube);
  ubtodf0 = COORDS.UBtoDF.get(cube);
  parity0 = cornerParity(cube);
  spent = 0; stop = false; bestLen = 23; best = [];
  path = new Array(32).fill(0);
  for (let d1 = 0; d1 <= 12 && d1 < bestLen && !stop; d1++) phase1(0, d1, twist0, flip0, slice0, 6);
  return best;
}
const stats = () => ({ spent, bestLen });

// ---------------------------------------------------------------- driver
function main() {
  initTables();
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const ids = readdirSync(inputDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  for (const id of ids) {
    let moves = [];
    try {
      const str = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
      const cube = Cube.fromFacelets(str);
      if (cube) moves = solveCube(cube);
    } catch { moves = []; }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

export { solveCube, main, stats };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
