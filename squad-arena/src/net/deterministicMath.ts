/**
 * Bit-identical Math for online lockstep matches.
 *
 * Every client simulates the whole battle, so all of them must compute exactly the same
 * numbers. +, -, *, / and Math.sqrt are exact IEEE operations everywhere, but sin, cos,
 * atan2, exp, pow… are not: Chrome (V8), Safari (JavaScriptCore) and Firefox may differ in
 * the last bit, and in a battle those bits grow into different fights. While an online match
 * runs, these functions replace the native ones with versions built only from exact
 * operations (fdlibm-style kernels), so a phone on Safari and a PC on Chrome stay in step.
 */

type MathFn = (...args: number[]) => number;

const PATCHED = [
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'expm1', 'log', 'log1p',
  'log2', 'log10', 'pow', 'hypot', 'sinh', 'cosh', 'tanh', 'cbrt',
] as const;

const native = new Map<string, MathFn>();
const M = Math as unknown as Record<string, MathFn>;
const nativeSqrt = Math.sqrt;
let installs = 0;

// ---- bit helpers (exact) ----
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const HI = LITTLE ? 1 : 0;
const LO = LITTLE ? 0 : 1;

/** 2^k for an integer k, built from bits. */
function pow2(k: number): number {
  if (k > 1023) return pow2(1023) * pow2(k - 1023);
  if (k < -1022) return pow2(-1022) * pow2(k + 1022);
  u32[HI] = (k + 1023) << 20;
  u32[LO] = 0;
  return f64[0];
}

// ---- sin / cos (fdlibm kernels, Cody-Waite reduction) ----
const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
  S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
  C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
const INV_PIO2 = 6.36619772367581382433e-01;
const PIO2_1 = 1.57079632673412561417e+00;
const PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21;

function kSin(x: number): number {
  const z = x * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x + x * z * (S1 + z * r);
}
function kCos(x: number): number {
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  const hz = 0.5 * z;
  const w = 1 - hz;
  return w + (((1 - w) - hz) + z * r);
}
/** Returns [quadrant, reduced angle in [-pi/4, pi/4]] (fdlibm medium-size reduction, two rounds). */
function reduce(x: number): [number, number] {
  const n = Math.round(x * INV_PIO2);
  const t = x - n * PIO2_1;
  const w1 = n * PIO2_2;
  const r = t - w1;
  const w = n * PIO2_2T - ((t - r) - w1);
  return [n, r - w];
}
function dsin(x: number): number {
  x = +x;
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) < 7.85398163397448278999e-01) return kSin(x);
  const [n, r] = reduce(x);
  switch (((n % 4) + 4) % 4) {
    case 0: return kSin(r);
    case 1: return kCos(r);
    case 2: return -kSin(r);
    default: return -kCos(r);
  }
}
function dcos(x: number): number {
  x = +x;
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) < 7.85398163397448278999e-01) return kCos(x);
  const [n, r] = reduce(x);
  switch (((n % 4) + 4) % 4) {
    case 0: return kCos(r);
    case 1: return -kSin(r);
    case 2: return -kCos(r);
    default: return kSin(r);
  }
}
function dtan(x: number): number {
  return dsin(x) / dcos(x);
}

// ---- atan / atan2 (fdlibm s_atan.c) ----
const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
];
const PI = 3.14159265358979311600e+00;
const PI_LO = 1.2246467991473531772e-16;
const PIO2 = 1.57079632679489655800e+00;

function datan(x: number): number {
  x = +x;
  if (x !== x) return NaN;
  if (x === Infinity) return PIO2;
  if (x === -Infinity) return -PIO2;
  const neg = x < 0 || Object.is(x, -0);
  let ax = Math.abs(x);
  let id = -1;
  if (ax < 0.4375) {
    if (ax < 1e-29) return x;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) { id = 0; ax = (2 * ax - 1) / (2 + ax); }
    else { id = 1; ax = (ax - 1) / (ax + 1); }
  } else if (ax < 2.4375) {
    id = 2; ax = (ax - 1.5) / (1 + 1.5 * ax);
  } else {
    id = 3; ax = -1 / ax;
  }
  const z = ax * ax;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  let r: number;
  if (id < 0) r = ax - ax * (s1 + s2);
  else r = ATANHI[id] - ((ax * (s1 + s2) - ATANLO[id]) - ax);
  return neg ? -r : r;
}

function datan2(y: number, x: number): number {
  y = +y; x = +x;
  if (x !== x || y !== y) return NaN;
  if (x === 1) return datan(y);
  const yNeg = y < 0 || Object.is(y, -0);
  if (y === 0) {
    if (x > 0 || Object.is(x, 0)) return y;
    return yNeg ? -PI : PI;
  }
  if (x === 0) return yNeg ? -PIO2 : PIO2;
  if (!Number.isFinite(x)) {
    if (!Number.isFinite(y)) {
      const v = x > 0 ? PIO2 / 2 : 3 * PIO2 / 2;
      return yNeg ? -v : v;
    }
    const v = x > 0 ? 0 : PI;
    return yNeg ? -v : v;
  }
  if (!Number.isFinite(y)) return yNeg ? -PIO2 : PIO2;
  const z = datan(Math.abs(y / x));
  if (x > 0) return yNeg ? -z : z;
  const v = PI - (z - PI_LO);
  return yNeg ? -v : v;
}

function dasin(x: number): number {
  x = +x;
  if (x !== x || x > 1 || x < -1) return NaN;
  return datan2(x, nativeSqrt((1 - x) * (1 + x)));
}
function dacos(x: number): number {
  x = +x;
  if (x !== x || x > 1 || x < -1) return NaN;
  return datan2(nativeSqrt((1 - x) * (1 + x)), x);
}

// ---- exp / log (fdlibm e_exp.c, e_log.c) ----
const LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10, INV_LN2 = 1.44269504088896338700e+00;
const P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05,
  P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;

function dexp(x: number): number {
  x = +x;
  if (x !== x) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  if (Math.abs(x) < 3.725290298461914e-09) return 1 + x;
  const k = Math.round(x * INV_LN2);
  const hi = x - k * LN2_HI;
  const lo = k * LN2_LO;
  const r = hi - lo;
  const t = r * r;
  const c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  const y = 1 - ((lo - (r * c) / (2 - c)) - hi);
  return y * pow2(k);
}
function dexpm1(x: number): number {
  x = +x;
  if (Math.abs(x) < 1e-5) return x + 0.5 * x * x + x * x * x / 6;
  return dexp(x) - 1;
}

const LG1 = 6.666666666666735130e-01, LG2 = 3.999999999940941908e-01, LG3 = 2.857142874366239149e-01,
  LG4 = 2.222219843214978396e-01, LG5 = 1.818357216161805012e-01, LG6 = 1.531383769920937332e-01,
  LG7 = 1.479819860511658591e-01;

function dlog(x: number): number {
  x = +x;
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (x < 2.2250738585072014e-308) { x *= 18014398509481984; k = -54; } // subnormal: scale by 2^54
  f64[0] = x;
  let hx = u32[HI];
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  // Normalise the mantissa into [sqrt(2)/2, sqrt(2)).
  const i = (hx + 0x95f64) & 0x100000;
  u32[HI] = hx | (i ^ 0x3ff00000);
  k += i >> 20;
  const f = f64[0] - 1;
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const R = t2 + t1;
  const hfsq = 0.5 * f * f;
  return k * LN2_HI - ((hfsq - (s * (hfsq + R) + k * LN2_LO)) - f);
}
function dlog1p(x: number): number {
  x = +x;
  if (Math.abs(x) < 1e-5) return x - 0.5 * x * x + x * x * x / 3;
  return dlog(1 + x);
}
const LOG2E = 1.4426950408889634, LOG10E = 0.4342944819032518;
function dlog2(x: number): number {
  const r = dlog(x) * LOG2E;
  const n = Math.round(r);
  return Math.abs(r - n) < 1e-12 && pow2(n) === x ? n : r;
}
function dlog10(x: number): number {
  const r = dlog(x) * LOG10E;
  const n = Math.round(r);
  return Math.abs(r - n) < 1e-12 && n >= -22 && n <= 22 && ipow(10, n) === x ? n : r;
}

// ---- pow ----
function ipow(base: number, n: number): number {
  let result = 1;
  let b = base;
  let e = Math.abs(n);
  while (e > 0) {
    if (e & 1) result *= b;
    b *= b;
    e >>>= 1;
  }
  return n < 0 ? 1 / result : result;
}
function dpow(x: number, y: number): number {
  x = +x; y = +y;
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;
  if (y === 1) return x;
  if (y === 0.5 && x >= 0 && x !== Infinity) return nativeSqrt(x);
  const yInt = Number.isInteger(y);
  if (yInt && Math.abs(y) <= 64) return ipow(x, y);
  if (x === 1) return 1;
  if (!Number.isFinite(y) || !Number.isFinite(x) || x === 0) {
    // Rare edge cases: no gameplay value reaches them, the spec answers are exact anyway.
    return native.get('pow')!(x, y);
  }
  if (x < 0) {
    if (!yInt) return NaN;
    const v = dexp(y * dlog(-x));
    return Math.abs(y % 2) === 1 ? -v : v;
  }
  return dexp(y * dlog(x));
}

function dhypot(...values: number[]): number {
  let sum = 0;
  let inf = false;
  let nan = false;
  for (const raw of values) {
    const v = +raw;
    if (v === Infinity || v === -Infinity) inf = true;
    else if (v !== v) nan = true;
    else sum += v * v;
  }
  if (inf) return Infinity;
  if (nan) return NaN;
  return nativeSqrt(sum);
}

function dsinh(x: number): number {
  if (Math.abs(x) < 1e-5) return x + x * x * x / 6;
  const e = dexp(x);
  return (e - 1 / e) / 2;
}
function dcosh(x: number): number {
  const e = dexp(x);
  return (e + 1 / e) / 2;
}
function dtanh(x: number): number {
  x = +x;
  if (x > 20) return 1;
  if (x < -20) return -1;
  if (Math.abs(x) < 1e-5) return x - x * x * x / 3;
  const e = dexp(2 * x);
  return (e - 1) / (e + 1);
}
function dcbrt(x: number): number {
  x = +x;
  if (x === 0 || !Number.isFinite(x)) return x;
  const neg = x < 0;
  const a = Math.abs(x);
  let r = dexp(dlog(a) / 3);
  // Two Newton steps make perfect cubes exact enough and keep the result deterministic.
  r = r - (r * r * r - a) / (3 * r * r);
  r = r - (r * r * r - a) / (3 * r * r);
  return neg ? -r : r;
}

const IMPL: Record<(typeof PATCHED)[number], MathFn> = {
  sin: dsin, cos: dcos, tan: dtan, asin: dasin, acos: dacos, atan: datan, atan2: datan2 as MathFn,
  exp: dexp, expm1: dexpm1, log: dlog, log1p: dlog1p, log2: dlog2, log10: dlog10, pow: dpow as MathFn,
  hypot: dhypot, sinh: dsinh, cosh: dcosh, tanh: dtanh, cbrt: dcbrt,
};

/** Swap in the deterministic functions. Nested calls are counted. */
export function installDeterministicMath(): void {
  if (installs++ > 0) return;
  for (const name of PATCHED) {
    native.set(name, M[name]);
    M[name] = IMPL[name];
  }
}

/** Put the native functions back once the online battle is over. */
export function removeDeterministicMath(): void {
  if (installs === 0 || --installs > 0) return;
  for (const name of PATCHED) {
    const fn = native.get(name);
    if (fn) M[name] = fn;
  }
}

export function deterministicMathActive(): boolean {
  return installs > 0;
}

/** For tests: the implementations without patching Math. */
export const deterministic = IMPL;
