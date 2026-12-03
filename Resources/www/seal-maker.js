// JEIL 오피스 도장 만들기 — 도장꾹(quote.jmv1.app)과 같은 방식
// 글꼴 윤곽선(opentype.js)으로 글자를 그려 SVG 도장을 만들고 PNG 로 바꿉니다. 모두 이 기기 안에서 처리합니다.
// 개인 도장: 원형·사각 두 가지(가로/세로 배치, 끝에 '인'·'印' 붙이기)
// 회사 도장: 둘레에 회사 이름, 가운데 원 안에 직함(대표이사 등)
export const FONTS = {
  solmoe: {label: '솔뫼체', file: 'solmoe.ttf', stroke: 1.2},
  arirang: {label: '아리랑체', file: 'arirang.ttf', stroke: 1.0},
  nanum: {label: '나눔명조', file: 'nanum.ttf', stroke: 1.3},
  a1: {label: '한자 둥근체', file: 'a1.ttf', stroke: 1.1},
};
export const INK = {red: '#C62828', vermilion: '#e2452b', blue: '#1f4fbf', black: '#222222'};
const BASE = new URL('./fonts/seal/', import.meta.url);
let otLoad = null;
const cache = {};

function loadOpentype() {
  if (window.opentype) return Promise.resolve();
  if (!otLoad) otLoad = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/opentype.min.js', import.meta.url).href;
    s.onload = ok; s.onerror = () => { otLoad = null; no(Error('도장 글꼴 도구를 불러오지 못했습니다.')); };
    document.head.append(s);
  });
  return otLoad;
}
export async function font(key) {
  const k = FONTS[key] ? key : 'solmoe';
  if (!cache[k]) cache[k] = (async () => {
    await loadOpentype();
    const r = await fetch(new URL(FONTS[k].file, BASE));
    if (!r.ok) throw Error('도장 글꼴을 불러오지 못했습니다.');
    return window.opentype.parse(await r.arrayBuffer());
  })().catch(e => { delete cache[k]; throw e; });
  return cache[k];
}
// 고른 글꼴에 없는 글자(예: 한글 글꼴의 '印', 한자 글꼴의 한글)는 다른 도장 글꼴로 그립니다
async function fontFor(main, ch, mainKey) {
  if (main.charToGlyphIndex(ch) > 0) return main;
  for (const k of [/[㐀-鿿]/.test(ch) ? 'a1' : 'solmoe', 'nanum', 'solmoe', 'a1']) {
    if (k === mainKey) continue;
    const f = await font(k);
    if (f.charToGlyphIndex(ch) > 0) return f;
  }
  return main;
}
async function centered(main, mainKey, ch, size, cx, cy) {
  const f = await fontFor(main, ch, mainKey);
  const b = f.getPath(ch, 0, 0, size).getBoundingBox();
  return f.getPath(ch, cx - (b.x1 + (b.x2 - b.x1) / 2), cy - (b.y1 + (b.y2 - b.y1) / 2), size).toPathData(2);
}
const svgWrap = inner => `<svg width="150" height="150" viewBox="0 0 150 150" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;

export async function personal({text, direction = 'horizontal', suffix = 'none', fontKey = 'solmoe', color = 'red'}) {
  let t = Array.from(String(text || '').replace(/\s+/g, '')).slice(0, 8).join('');
  if (!t) throw Error('도장에 넣을 이름을 입력하세요.');
  if (suffix === 'ko') t += '인'; else if (suffix === 'hanja') t += '印';
  const ink = INK[color] || INK.red, f = await font(fontKey), chars = Array.from(t), len = chars.length;
  let d = '';
  // 배치는 도장꾹과 똑같이 합니다
  if (direction === 'vertical') {
    const fs = len <= 2 ? 52 : len <= 3 ? 42 : len <= 4 ? 36 : 28, lh = fs * 1.1;
    let y = 75 - (len - 1) * lh / 2;
    for (const c of chars) { d += await centered(f, fontKey, c, fs, 75, y); y += lh; }
  } else if (len === 4) {
    const fs = 48, g = 28, pos = [[75 - g, 75 - g], [75 + g, 75 - g], [75 - g, 75 + g], [75 + g, 75 + g]];
    for (let i = 0; i < 4; i++) d += await centered(f, fontKey, chars[i], fs, pos[i][0], pos[i][1]);
  } else if (len === 1) {
    d += await centered(f, fontKey, chars[0], 74, 75, 75);
  } else {
    const fs = len <= 2 ? 50 : len <= 6 ? 42 : 34, mid = Math.ceil(len / 2), lh = fs * 1.1, gap = 25;
    const col1 = chars.slice(0, mid).reverse(), col2 = chars.slice(mid);
    let y = 75 - (col1.length - 1) * lh / 2;
    for (const c of col1) { d += await centered(f, fontKey, c, fs, 75 + gap, y); y += lh; }
    y = 75 - (col2.length - 1) * lh / 2;
    for (const c of col2) { d += await centered(f, fontKey, c, fs, 75 - gap, y); y += lh; }
  }
  const sw = (FONTS[fontKey] || FONTS.solmoe).stroke;
  const body = `<path d="${d}" fill="${ink}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  return [
    {shape: 'circle', label: t, svg: svgWrap(`<circle cx="75" cy="75" r="70" fill="none" stroke="${ink}" stroke-width="6"/>${body}`)},
    {shape: 'square', label: t, svg: svgWrap(`<rect x="5" y="5" width="140" height="140" fill="none" stroke="${ink}" stroke-width="6" rx="8"/>${body}`)},
  ];
}

export async function corporate({name, title, fontKey = 'nanum', color = 'red'}) {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24); title = String(title || '').replace(/\s+/g, '').slice(0, 6);
  if (!name) throw Error('회사 이름을 입력하세요.');
  if (!title) throw Error('가운데 넣을 직함을 입력하세요. (예: 대표이사)');
  const ink = INK[color] || INK.red, f = await font(fontKey);
  let el = `<circle cx="75" cy="22" r="4" fill="${ink}"/><circle cx="75" cy="75" r="38" fill="none" stroke="${ink}" stroke-width="3"/>`;
  if (title.length === 4) {
    const fs = 24, lh = fs * 0.9;
    el += `<path d="${await centered(f, fontKey, title.slice(0, 2), fs, 75, 75 - lh / 2)}" fill="${ink}"/><path d="${await centered(f, fontKey, title.slice(2), fs, 75, 75 + lh / 2)}" fill="${ink}"/>`;
  } else {
    el += `<path d="${await centered(f, fontKey, title, title.length <= 2 ? 28 : title.length <= 3 ? 24 : 18, 75, 75)}" fill="${ink}"/>`;
  }
  const radius = 50, total = Math.PI * 1.7, chars = Array.from(name);
  const w1 = f.getAdvanceWidth(name, 1);
  const fs = Math.max(14, Math.min(w1 > 0 ? radius * total / w1 : 20, 29));
  const step = chars.length > 1 ? total / (chars.length - 1) : 0, start = Math.PI / 2 - total / 2;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === ' ') continue;
    const a = start + i * step, x = 75 + radius * Math.cos(a), y = 75 + radius * Math.sin(a);
    const cf = await fontFor(f, chars[i], fontKey), p = cf.getPath(chars[i], 0, 0, fs), b = p.getBoundingBox();
    el += `<path d="${p.toPathData(2)}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${((a + Math.PI / 2) * 180 / Math.PI).toFixed(2)}) translate(${(-(b.x1 + b.x2) / 2).toFixed(2)} ${(-(b.y1 + b.y2) / 2).toFixed(2)})" fill="${ink}"/>`;
  }
  return [{shape: 'corporate', label: name, svg: svgWrap(`<circle cx="75" cy="75" r="70" fill="none" stroke="${ink}" stroke-width="6"/>${el}`)}];
}

export function svgToPng(svg, size = 600) {
  return new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = size; c.getContext('2d').drawImage(im, 0, 0, size, size); ok(c.toDataURL('image/png')); };
    im.onerror = () => no(Error('도장 그림을 만들지 못했습니다.'));
    im.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  });
}
export async function make(opts) {
  const list = opts.type === 'corporate' ? await corporate(opts) : await personal(opts);
  return Promise.all(list.map(async s => ({...s, src: await svgToPng(s.svg)})));
}
