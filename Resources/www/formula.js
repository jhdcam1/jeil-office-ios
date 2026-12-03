// JEIL 오피스 수식 계산기 v1.1.0
// v1.0.7은 + − × ÷ 와 SUM·AVERAGE·MIN·MAX·COUNT만 계산했고 % 를 나머지 연산으로 잘못 처리했습니다.
// 이 모듈은 엑셀과 같은 우선순위(비교 < & < +- < */ < ^ < 단항 < %)로 식을 해석하고
// 자주 쓰는 함수 50여 개, 다른 시트 참조('시트 이름'!A1:B3), 문자열·논리값을 지원합니다.
// 모르는 함수는 #NAME? 오류를 던지며, 호출하는 쪽은 파일에 저장된 계산값을 대신 표시합니다.

export class FormulaError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = code => { throw new FormulaError(code); };
const MAX_CELLS = 50000;

// ---------------------------------------------------------------- 주소 도우미
export function colToIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
export function indexToCol(index) {
  let s = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function parseAddress(addr) {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(addr);
  return m ? {c: colToIndex(m[1]), r: Number(m[2]) - 1} : null;
}
export const encode = (r, c) => indexToCol(c) + (r + 1);

// ---------------------------------------------------------------- 토큰 분리
function tokenize(src) {
  const out = [];
  let i = 0;
  const ref = /^(?:(?:'((?:[^']|'')+)'|([^\s!'"(),:;&=<>+\-*/^%]+))!)?(\$?[A-Z]{1,3}\$?\d{1,7})(?::(\$?[A-Z]{1,3}\$?\d{1,7}))?(?![A-Z0-9_(])/i;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    let m;
    if ((m = /^\d*\.?\d+(?:e[+-]?\d+)?/i.exec(rest))) { out.push({t: 'num', v: Number(m[0])}); i += m[0].length; continue; }
    if (ch === '"') {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) fail('#VALUE!');
        if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j += 2; continue; } break; }
        s += src[j++];
      }
      out.push({t: 'str', v: s}); i = j + 1; continue;
    }
    if ((m = ref.exec(rest))) {
      const sheet = m[1] != null ? m[1].replace(/''/g, "'") : m[2] ?? null;
      out.push({t: 'ref', sheet, a: m[3].replace(/\$/g, '').toUpperCase(), b: m[4]?.replace(/\$/g, '').toUpperCase() ?? null});
      i += m[0].length; continue;
    }
    if ((m = /^[A-Z_][A-Z0-9_.]*(?=\s*\()/i.exec(rest))) { out.push({t: 'fn', v: m[0].toUpperCase()}); i += m[0].length; continue; }
    if ((m = /^(TRUE|FALSE)(?![A-Z0-9_])/i.exec(rest))) { out.push({t: 'bool', v: m[1].toUpperCase() === 'TRUE'}); i += m[0].length; continue; }
    if ((m = /^#(?:DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!)/i.exec(rest))) { out.push({t: 'err', v: m[0].toUpperCase()}); i += m[0].length; continue; }
    if ((m = /^(<>|<=|>=|[-+*/^%&=<>(),;])/.exec(rest))) { out.push({t: 'op', v: m[0] === ';' ? ',' : m[0]}); i += m[0].length; continue; }
    fail('#NAME?');
  }
  return out;
}

// ---------------------------------------------------------------- 값 변환
const isRange = v => v && typeof v === 'object' && v.range;
const flat = v => isRange(v) ? v.range.flat() : [v];
const scalar = v => isRange(v) ? v.range[0]?.[0] ?? '' : v;
function num(v) {
  if (isRange(v)) v = v.range[0]?.[0];
  if (v instanceof FormulaError) throw v;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v == null || v === '') return 0;
  if (typeof v === 'string' && v.startsWith('#')) fail(v);
  const s = String(v).trim().replace(/,/g, '');
  const pct = s.endsWith('%');
  const n = Number(pct ? s.slice(0, -1) : s);
  if (s === '' || !Number.isFinite(n)) fail('#VALUE!');
  return pct ? n / 100 : n;
}
function text(v) {
  if (isRange(v)) v = v.range[0]?.[0];
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return String(Math.round(v * 1e12) / 1e12);
  return String(v);
}
function bool(v) {
  if (isRange(v)) v = v.range[0]?.[0];
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') { const u = v.toUpperCase(); if (u === 'TRUE') return true; if (u === 'FALSE') return false; }
  return num(v) !== 0;
}
const numbers = args => args.flatMap(a => isRange(a) ? flat(a).filter(x => typeof x === 'number') : [num(a)]);
function compare(a, b) {
  a = scalar(a); b = scalar(b);
  const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
  if (a == null || a === '') a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b == null || b === '') b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  return a < b ? -1 : a > b ? 1 : 0;
}
function criterion(c) {
  c = scalar(c);
  if (typeof c === 'number' || typeof c === 'boolean') return v => compare(v, c) === 0;
  const m = /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(text(c));
  const op = m[1] || '=', raw = m[2];
  const n = raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
  const target = n ?? raw;
  if (n == null && (op === '=' || op === '<>') && /[*?]/.test(raw)) {
    const re = new RegExp('^' + raw.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'is');
    return v => (op === '=') === re.test(text(v));
  }
  return v => {
    if (n != null && typeof v !== 'number') return op === '<>';
    const d = compare(v ?? '', target);
    return {'=': d === 0, '<>': d !== 0, '<': d < 0, '>': d > 0, '<=': d <= 0, '>=': d >= 0}[op];
  };
}
function roundTo(x, digits, mode) {
  const f = 10 ** digits, v = Math.abs(x) * f;
  const r = mode === 'up' ? Math.ceil(v - 1e-9) : mode === 'down' ? Math.floor(v + 1e-9) : Math.round(v + 1e-9);
  return Math.sign(x) * r / f;
}
const serialDate = d => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);

// ---------------------------------------------------------------- 함수 목록
const lazy = new Set(['IF', 'IFERROR', 'IFNA']);
const FN = {
  SUM: a => numbers(a).reduce((s, x) => s + x, 0),
  PRODUCT: a => numbers(a).reduce((s, x) => s * x, 1),
  AVERAGE: a => { const n = numbers(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : fail('#DIV/0!'); },
  MIN: a => { const n = numbers(a); return n.length ? Math.min(...n) : 0; },
  MAX: a => { const n = numbers(a); return n.length ? Math.max(...n) : 0; },
  MEDIAN: a => { const n = numbers(a).sort((x, y) => x - y); if (!n.length) fail('#NUM!'); const h = n.length >> 1; return n.length % 2 ? n[h] : (n[h - 1] + n[h]) / 2; },
  COUNT: a => a.flatMap(flat).filter(x => typeof x === 'number').length,
  COUNTA: a => a.flatMap(flat).filter(x => x != null && x !== '').length,
  COUNTBLANK: a => a.flatMap(flat).filter(x => x == null || x === '').length,
  COUNTIF: ([range, c]) => { const ok = criterion(c); return flat(range).filter(v => ok(v)).length; },
  SUMIF: ([range, c, sum]) => { const ok = criterion(c), src = flat(range), vals = sum ? flat(sum) : src; return src.reduce((s, v, i) => s + (ok(v) && typeof vals[i] === 'number' ? vals[i] : 0), 0); },
  AVERAGEIF: ([range, c, avg]) => { const ok = criterion(c), src = flat(range), vals = avg ? flat(avg) : src; const hit = src.map((v, i) => ok(v) && typeof vals[i] === 'number' ? vals[i] : null).filter(v => v != null); return hit.length ? hit.reduce((s, x) => s + x, 0) / hit.length : fail('#DIV/0!'); },
  IF: (a, ev) => bool(ev(a[0])) ? (a.length > 1 ? ev(a[1]) : true) : (a.length > 2 ? ev(a[2]) : false),
  IFERROR: (a, ev) => { try { const v = scalar(ev(a[0])); if (typeof v === 'string' && /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!)$/.test(v)) return ev(a[1]); return v; } catch (e) { if (e instanceof FormulaError) return ev(a[1]); throw e; } },
  IFNA: (a, ev) => { try { return ev(a[0]); } catch (e) { if (e instanceof FormulaError && e.code === '#N/A') return ev(a[1]); throw e; } },
  AND: a => a.flatMap(flat).filter(v => v !== '' && v != null).every(bool),
  OR: a => a.flatMap(flat).filter(v => v !== '' && v != null).some(bool),
  NOT: ([v]) => !bool(v),
  ROUND: ([x, d = 0]) => roundTo(num(x), Math.trunc(num(d))),
  ROUNDUP: ([x, d = 0]) => roundTo(num(x), Math.trunc(num(d)), 'up'),
  ROUNDDOWN: ([x, d = 0]) => roundTo(num(x), Math.trunc(num(d)), 'down'),
  TRUNC: ([x, d = 0]) => roundTo(num(x), Math.trunc(num(d)), 'down'),
  INT: ([x]) => Math.floor(num(x)),
  ABS: ([x]) => Math.abs(num(x)),
  SIGN: ([x]) => Math.sign(num(x)),
  MOD: ([x, y]) => { const d = num(y); if (!d) fail('#DIV/0!'); const v = num(x); return v - d * Math.floor(v / d); },
  POWER: ([x, y]) => num(x) ** num(y),
  SQRT: ([x]) => { const v = num(x); return v < 0 ? fail('#NUM!') : Math.sqrt(v); },
  PI: () => Math.PI,
  CONCAT: a => a.flatMap(flat).map(text).join(''),
  CONCATENATE: a => a.map(text).join(''),
  TEXTJOIN: ([sep, skip, ...rest]) => rest.flatMap(flat).filter(v => !bool(skip) || (v != null && v !== '')).map(text).join(text(sep)),
  LEN: ([s]) => [...text(s)].length,
  LEFT: ([s, n = 1]) => [...text(s)].slice(0, num(n)).join(''),
  RIGHT: ([s, n = 1]) => { const c = [...text(s)], k = num(n); return k ? c.slice(-k).join('') : ''; },
  MID: ([s, start, n]) => [...text(s)].slice(num(start) - 1, num(start) - 1 + num(n)).join(''),
  UPPER: ([s]) => text(s).toUpperCase(),
  LOWER: ([s]) => text(s).toLowerCase(),
  TRIM: ([s]) => text(s).trim().replace(/ {2,}/g, ' '),
  SUBSTITUTE: ([s, from, to]) => text(s).split(text(from)).join(text(to)),
  REPT: ([s, n]) => text(s).repeat(Math.max(0, num(n))),
  VALUE: ([s]) => num(s),
  TEXT: ([v, fmt]) => { const n = num(v), f = text(fmt); const d = (f.split('.')[1] || '').replace(/[^0#]/g, '').length; const s = n.toFixed(d); return f.includes(',') ? Number(s).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}) : s; },
  ISBLANK: ([v]) => (v = scalar(v)) == null || v === '',
  ISNUMBER: ([v]) => typeof scalar(v) === 'number',
  ISTEXT: ([v]) => typeof (v = scalar(v)) === 'string' && v !== '' && !v.startsWith('#'),
  TODAY: () => serialDate(new Date()),
  YEAR: ([v]) => new Date(Date.UTC(1899, 11, 30) + num(v) * 86400000).getUTCFullYear(),
  MONTH: ([v]) => new Date(Date.UTC(1899, 11, 30) + num(v) * 86400000).getUTCMonth() + 1,
  DAY: ([v]) => new Date(Date.UTC(1899, 11, 30) + num(v) * 86400000).getUTCDate(),
  DATE: ([y, m, d]) => Math.floor((Date.UTC(num(y), num(m) - 1, num(d)) - Date.UTC(1899, 11, 30)) / 86400000),
  VLOOKUP: ([key, table, col, approx = true]) => {
    const rows = isRange(table) ? table.range : fail('#REF!'), c = num(col) - 1;
    if (c < 0 || c >= (rows[0]?.length || 0)) fail('#REF!');
    if (!bool(approx)) { const hit = rows.find(r => compare(r[0], key) === 0); return hit ? hit[c] ?? '' : fail('#N/A'); }
    let found = null; for (const r of rows) { if (compare(r[0], key) <= 0) found = r; else break; }
    return found ? found[c] ?? '' : fail('#N/A');
  },
  HLOOKUP: ([key, table, row, approx = true]) => {
    const rows = isRange(table) ? table.range : fail('#REF!'), r = num(row) - 1;
    if (r < 0 || r >= rows.length) fail('#REF!');
    const head = rows[0];
    let idx = -1;
    if (!bool(approx)) idx = head.findIndex(v => compare(v, key) === 0);
    else for (let i = 0; i < head.length && compare(head[i], key) <= 0; i++) idx = i;
    return idx < 0 ? fail('#N/A') : rows[r][idx] ?? '';
  },
  INDEX: ([table, row, col = 1]) => { const rows = isRange(table) ? table.range : [[table]]; const r = num(row) - 1, c = num(col) - 1; if (r < 0 || c < 0 || r >= rows.length || c >= rows[0].length) fail('#REF!'); return rows[r][c] ?? ''; },
  MATCH: ([key, range, type = 1]) => { const v = flat(range), t = num(type); if (t === 0) { const i = v.findIndex(x => compare(x, key) === 0); return i < 0 ? fail('#N/A') : i + 1; } let idx = -1; for (let i = 0; i < v.length; i++) { const d = compare(v[i], key); if (t > 0 ? d <= 0 : d >= 0) idx = i; else break; } return idx < 0 ? fail('#N/A') : idx + 1; },
  RANK: ([x, range, order = 0]) => { const v = num(x), n = numbers([range]); if (!n.includes(v)) fail('#N/A'); return 1 + n.filter(y => num(order) ? y < v : y > v).length; },
  LARGE: ([range, k]) => { const n = numbers([range]).sort((a, b) => b - a), i = num(k) - 1; return i >= 0 && i < n.length ? n[i] : fail('#NUM!'); },
  SMALL: ([range, k]) => { const n = numbers([range]).sort((a, b) => a - b), i = num(k) - 1; return i >= 0 && i < n.length ? n[i] : fail('#NUM!'); },
};
FN.AVG = FN.AVERAGE;
export const supportedFunctions = Object.keys(FN).sort();

// ---------------------------------------------------------------- 계산
// getCell(sheetName|null, 'A1') → 셀 값(숫자·문자·논리·빈 값)
export function evaluate(formula, getCell) {
  const tokens = tokenize(String(formula).replace(/^=/, ''));
  let pos = 0;
  const peek = () => tokens[pos], next = () => tokens[pos++];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;

  function resolve(tok) {
    // 셀 하나도 범위로 다룹니다: SUM(A1)처럼 함수 인자일 때 엑셀과 같이 빈 칸·글자를 건너뜁니다.
    if (!tok.b) return {range: [[getCell(tok.sheet, tok.a)]]};
    const s = parseAddress(tok.a), e = parseAddress(tok.b);
    const r0 = Math.min(s.r, e.r), r1 = Math.max(s.r, e.r), c0 = Math.min(s.c, e.c), c1 = Math.max(s.c, e.c);
    if ((r1 - r0 + 1) * (c1 - c0 + 1) > MAX_CELLS) fail('#REF!');
    const range = [];
    for (let r = r0; r <= r1; r++) { const row = []; for (let c = c0; c <= c1; c++) row.push(getCell(tok.sheet, encode(r, c))); range.push(row); }
    return {range};
  }
  // 함수 인자는 IF처럼 필요한 쪽만 계산하도록 [시작, 끝] 토큰 구간으로 모았다가 평가합니다.
  function parseArgs() {
    const spans = [];
    if (isOp(')')) { next(); return spans; }
    for (;;) {
      const start = pos;
      if (isOp(',') || isOp(')')) spans.push(null); else { skipExpr(); spans.push([start, pos]); }
      const t = next();
      if (!t || t.t !== 'op') fail('#VALUE!');
      if (t.v === ')') return spans;
      if (t.v !== ',') fail('#VALUE!');
    }
  }
  function skipExpr() {
    let depth = 0;
    while (pos < tokens.length) {
      const t = peek();
      if (t.t === 'op' && depth === 0 && (t.v === ',' || t.v === ')')) return;
      if (t.t === 'op' && t.v === '(') depth++;
      if (t.t === 'op' && t.v === ')') depth--;
      pos++;
    }
  }
  function evalSpan(span) {
    if (!span) return '';
    const saved = pos; pos = span[0];
    try {
      const v = comparison();
      if (pos !== span[1]) fail('#VALUE!');
      return v;
    } finally { pos = saved; }
  }
  function primary() {
    const t = next();
    if (!t) fail('#VALUE!');
    if (t.t === 'num' || t.t === 'str' || t.t === 'bool') return t.v;
    if (t.t === 'err') fail(t.v);
    if (t.t === 'ref') return resolve(t);
    if (t.t === 'fn') {
      next(); // (
      const fn = FN[t.v.replace(/^_XLFN\./, '')];
      if (!fn) fail('#NAME?');
      const spans = parseArgs();
      if (lazy.has(t.v)) return fn(spans, evalSpan);
      const args = spans.map(evalSpan);
      for (const a of args) if (a instanceof FormulaError) throw a;
      return fn(args);
    }
    if (t.t === 'op' && t.v === '(') { const v = comparison(); if (!(next()?.v === ')')) fail('#VALUE!'); return v; }
    fail('#VALUE!');
  }
  function postfix() { let v = primary(); while (isOp('%')) { next(); v = num(v) / 100; } return v; }
  function unary() {
    if (isOp('-')) { next(); return -num(unary()); }
    if (isOp('+')) { next(); return unary(); }
    return postfix();
  }
  function power() { let v = unary(); while (isOp('^')) { next(); v = num(v) ** num(unary()); } return v; }
  function term() {
    let v = power();
    while (isOp('*') || isOp('/')) {
      const op = next().v, b = num(power()), a = num(v);
      if (op === '/' && b === 0) fail('#DIV/0!');
      v = op === '*' ? a * b : a / b;
    }
    return v;
  }
  function additive() { let v = term(); while (isOp('+') || isOp('-')) { const op = next().v, b = num(term()), a = num(v); v = op === '+' ? a + b : a - b; } return v; }
  function concat() { let v = additive(); while (isOp('&')) { next(); v = text(v) + text(additive()); } return v; }
  function comparison() {
    let v = concat();
    while (['=', '<>', '<', '>', '<=', '>='].some(isOp)) {
      const op = next().v, b = concat(), a = v;
      const d = compare(isRange(a) ? a.range[0][0] : a, isRange(b) ? b.range[0][0] : b);
      v = {'=': d === 0, '<>': d !== 0, '<': d < 0, '>': d > 0, '<=': d <= 0, '>=': d >= 0}[op];
    }
    return v;
  }
  let result = comparison();
  if (pos !== tokens.length) fail('#VALUE!');
  if (isRange(result)) result = result.range[0]?.[0] ?? 0;
  if (typeof result === 'number' && !Number.isFinite(result)) fail('#NUM!');
  if (typeof result === 'number') result = Math.round(result * 1e12) / 1e12;
  return result ?? 0;
}
