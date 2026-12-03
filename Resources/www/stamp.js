// JEIL 오피스 도장 찍기 v1.2.0 (도장 만들기는 도장꾹 방식: seal-maker.js)
// - 이름으로 도장 만들기: 원형(개인 도장)·사각(직인/회사 인감)·타원, 붉은 인주 질감
// - 도장 이미지 추가: 스캔하거나 찍어 둔 도장 사진의 흰 배경을 지워 투명하게 만듭니다
// - 만든 도장은 이 기기(브라우저 저장소)에만 보관하고, 문서에 찍을 때만 문서 안에 들어갑니다
import * as SEAL from './seal-maker.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const KEY = 'jeil-stamps-v1', MAX = 12;
const INK = {red: '#d1202f', vermilion: '#e2452b', blue: '#1f4fbf', black: '#222222'};
const SEAL_FONT = '"HY견명조", "HYGothic-Extra", "궁서", "Gungsuh", "바탕", "Batang", "Noto Serif KR", serif';

export function list() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
function persist(items) { try { localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX))); return true; } catch { return false; } }
export function add(item) { const items = [{id: crypto.randomUUID?.() || String(Date.now()), ...item}, ...list()]; persist(items); return items[0]; }
export function remove(id) { persist(list().filter(s => s.id !== id)); }

// ------------------------------------------------------------------ 이름으로 도장 만들기
// 한국 도장 관례: 글자를 위→아래, 오른쪽 열→왼쪽 열 순서로 배치합니다.
function layout(chars, shape) {
  const n = chars.length;
  if (shape === 'square') {
    if (n <= 1) return [[chars]];
    if (n === 2) return [chars];
    const rows = n <= 4 ? 2 : 3, cols = Math.ceil(n / rows), grid = [];
    for (let c = 0; c < cols; c++) grid.push(chars.slice(c * rows, c * rows + rows));
    return grid; // grid[열] = 위에서 아래 글자들, 첫 열을 오른쪽에 둡니다
  }
  if (n <= 3) return [chars]; // 원형: 세로 한 줄
  const half = Math.ceil(n / 2);
  return [chars.slice(0, half), chars.slice(half)];
}
export function makeSeal({text, shape = 'circle', color = 'red', size = 360}) {
  const chars = Array.from(String(text || '').replace(/\s+/g, '')).slice(0, 9);
  if (!chars.length) throw Error('도장에 넣을 이름을 입력하세요.');
  const ink = INK[color] || INK.red;
  const W = shape === 'oval' ? Math.round(size * 0.72) : size, H = size;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.strokeStyle = ink; g.fillStyle = ink;
  const border = Math.max(8, size * 0.045), pad = border * 1.8;
  // 테두리
  g.lineWidth = border;
  if (shape === 'square') { const r = size * 0.04; roundRect(g, border / 2, border / 2, W - border, H - border, r); g.stroke(); }
  else { g.beginPath(); g.ellipse(W / 2, H / 2, W / 2 - border / 2, H / 2 - border / 2, 0, 0, Math.PI * 2); g.stroke(); }
  // 글자
  const cols = layout(chars, shape), nCols = cols.length, nRows = Math.max(...cols.map(col => col.length));
  const innerW = (W - pad * 2) * (shape === 'square' ? 0.96 : 0.74), innerH = (H - pad * 2) * (shape === 'square' ? 0.96 : 0.9);
  const cellW = innerW / nCols, cellH = innerH / nRows;
  const fontSize = Math.min(cellW * 0.98, cellH * 1.02);
  g.font = `900 ${fontSize}px ${SEAL_FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const x0 = (W - innerW) / 2, y0 = (H - innerH) / 2;
  cols.forEach((col, ci) => {
    const x = x0 + innerW - cellW * (ci + 0.5); // 오른쪽 열부터
    const offset = (nRows - col.length) * cellH / 2;
    col.forEach((ch, ri) => {
      const y = y0 + offset + cellH * (ri + 0.5);
      g.save(); g.translate(x, y); g.scale(cellW / fontSize > 1.15 ? 1.12 : 1, cellH / fontSize > 1.15 ? 1.15 : 1);
      g.lineWidth = Math.max(1.5, fontSize * 0.045); g.lineJoin = 'round';
      g.fillText(ch, 0, fontSize * 0.04); g.strokeText(ch, 0, fontSize * 0.04); g.restore();
    });
  });
  inkTexture(g, W, H);
  return c.toDataURL('image/png');
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// 실제 인주처럼 군데군데 잉크가 덜 묻은 자국을 만듭니다(같은 이름이면 같은 무늬).
function inkTexture(g, W, H) {
  const img = g.getImageData(0, 0, W, H), d = img.data;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const blots = Array.from({length: 26}, () => ({x: rnd() * W, y: rnd() * H, r: (0.02 + rnd() * 0.07) * W, k: 0.25 + rnd() * 0.5}));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (!d[i + 3]) continue;
    let a = 0.9 + rnd() * 0.1;
    for (const b of blots) { const dist = Math.hypot(x - b.x, y - b.y); if (dist < b.r) a *= 1 - b.k * (1 - dist / b.r); }
    if (rnd() < 0.035) a *= 0.25;
    d[i + 3] = Math.round(d[i + 3] * a);
  }
  g.putImageData(img, 0, 0);
}

// ------------------------------------------------------------------ 도장 파일 가져오기
// 지원: PNG·JPG·WEBP·GIF·BMP·SVG. 이미 투명 배경인 PNG는 그대로 쓰고(가장자리만 정리),
// 흰 종이에 찍어 스캔·촬영한 도장은 흰 배경을 지워 투명하게 만듭니다.
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg';
export async function fromImage(file, {removeWhite = 'auto', maxSide = 600} = {}) {
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(file.name)) throw Error('도장 파일은 PNG·JPG·SVG 등 이미지 파일이어야 합니다.');
  if (file.size > 10 * 1024 * 1024) throw Error('도장 파일은 10MB 이하로 선택하세요.');
  const url = URL.createObjectURL(file.type || !/\.svg$/i.test(file.name) ? file : new Blob([file], {type: 'image/svg+xml'}));
  try {
    const im = new Image(); im.src = url;
    try { await im.decode(); } catch { throw Error('이미지를 읽을 수 없습니다. 다른 형식(PNG·JPG)으로 저장해 다시 시도하세요.'); }
    const nw = im.naturalWidth || 400, nh = im.naturalHeight || 400;
    const scale = Math.min(1, maxSide / Math.max(nw, nh)) * (/\.svg$/i.test(file.name) ? Math.max(1, maxSide / Math.max(nw, nh)) : 1);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(nw * scale)); c.height = Math.max(1, Math.round(nh * scale));
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
    let transparent = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] < 250) transparent++;
    const hasAlpha = transparent > d.length / 16 * 0.02;
    const strip = removeWhite === 'auto' ? !hasAlpha : !!removeWhite;
    let minX = c.width, minY = c.height, maxX = 0, maxY = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (strip) {
        // 밝은 부분일수록 더 투명하게(가장자리를 부드럽게), 색이 진한 인주는 그대로
        const light = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
        d[i + 3] = Math.round(d[i + 3] * (sat > 60 ? 1 : Math.max(0, Math.min(1, (235 - light) / 70))));
      }
      if (d[i + 3] > 24) { const p = i / 4, x = p % c.width, y = (p / c.width) | 0; if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
    }
    g.putImageData(img, 0, 0);
    if (maxX <= minX || maxY <= minY) throw Error('도장 모양을 찾지 못했습니다. 흰 바탕에 찍힌 도장이나 투명 배경 PNG를 사용하세요.');
    const out = document.createElement('canvas'), m = 4;
    out.width = maxX - minX + 1 + m * 2; out.height = maxY - minY + 1 + m * 2;
    out.getContext('2d').drawImage(c, minX - m, minY - m, out.width, out.height, 0, 0, out.width, out.height);
    return {src: out.toDataURL('image/png'), stripped: strip};
  } finally { URL.revokeObjectURL(url); }
}

export function dataUrlBytes(url) { const b = atob(url.split(',')[1]); return Uint8Array.from(b, c => c.charCodeAt(0)); }
export async function naturalSize(url) { const im = new Image(); im.src = url; await im.decode(); return {w: im.naturalWidth, h: im.naturalHeight}; }
// 기울기(도)를 적용한 새 도장 이미지. 실제로 찍은 듯 약간 기울일 때 씁니다.
export async function rotated(src, deg) {
  if (!deg) return src;
  const im = new Image(); im.src = src; await im.decode();
  const r = deg * Math.PI / 180, w = im.naturalWidth, h = im.naturalHeight;
  const W = Math.ceil(Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r))), H = Math.ceil(Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r)));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.translate(W / 2, H / 2); g.rotate(r); g.drawImage(im, -w / 2, -h / 2);
  return c.toDataURL('image/png');
}

// ------------------------------------------------------------------ 도장 고르기 창
// 반환: {src, width(px), height, w, h, allPages} 또는 null
export function pick({kindLabel = '문서', multiPage = false} = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'jeil-layer stamp-dialog';
    const pref = (k, v) => { try { const x = localStorage.getItem(k); return x == null ? v : JSON.parse(x); } catch { return v; } };
    const setPref = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    let size = Number(pref('jeil-stamp-size', 72)) || 72, angle = Number(pref('jeil-stamp-angle', 0)) || 0, chosen = null, done = false, temp = null;
    d.innerHTML = `<h2>도장 찍기</h2>
<div class="stamp-file" id="stampDrop" tabindex="0" role="button" aria-label="도장 파일 선택 또는 끌어 놓기">
 <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v5l3 4H6l3-4z M5 15h14v3H5z M4 21h16"/></svg>
 <div><strong>준비한 도장 파일 넣기</strong><span>PNG·JPG·SVG 파일을 누르거나 여기로 끌어 놓으세요. 흰 배경은 자동으로 지웁니다.</span></div>
 <label class="stamp-check" title="체크하면 다음에도 고를 수 있게 내 도장에 보관합니다"><input type="checkbox" id="stampKeep" checked> 내 도장에 보관</label>
</div>
<input type="file" id="stampFile" accept="${ACCEPT}" hidden>
<div class="stamp-cols">
 <section class="stamp-pick" aria-label="내 도장">
  <h3>내 도장 <small>눌러서 고르기 · 두 번 누르면 바로 찍기</small></h3>
  <div class="stamp-grid" id="stampGrid"></div>
 </section>
 <section class="stamp-make" aria-label="도장 만들기">
  <h3>도장 만들기 <small>도장꾹과 같은 도장</small></h3>
  <div class="stamp-tabs" role="tablist"><button type="button" role="tab" data-type="personal" class="on">개인 도장</button><button type="button" role="tab" data-type="corporate">회사 도장</button></div>
  <div class="stamp-fields" data-for="personal">
   <label class="stamp-field">이름 <input id="stampName" maxlength="8" placeholder="예: 홍길동" autocomplete="off"></label>
   <div class="stamp-row"><label class="stamp-field">배치 <select id="stampDir"><option value="horizontal">가로</option><option value="vertical">세로</option></select></label>
   <label class="stamp-field">끝 글자 <select id="stampSuffix"><option value="none">없음</option><option value="ko">인</option><option value="hanja">印</option></select></label></div>
  </div>
  <div class="stamp-fields" data-for="corporate" hidden>
   <label class="stamp-field">회사 이름 <small>(둘레)</small> <input id="stampCorp" maxlength="24" placeholder="예: 주식회사 제일영상비전" autocomplete="off"></label>
   <label class="stamp-field">직함 <small>(가운데)</small> <input id="stampTitle" maxlength="6" value="대표이사" autocomplete="off"></label>
  </div>
  <div class="stamp-row"><label class="stamp-field">글꼴 <select id="stampFont">${Object.entries(SEAL.FONTS).map(([k, f]) => `<option value="${k}">${f.label}</option>`).join('')}</select></label>
  <div class="stamp-colors" role="radiogroup" aria-label="인주 색">${Object.entries({red: '빨강', vermilion: '주황빛', blue: '파랑', black: '검정'}).map(([k, l], i) => `<label title="${l}"><input type="radio" name="stampColor" value="${k}" ${i ? '' : 'checked'}><i style="background:${SEAL.INK[k]}"></i></label>`).join('')}</div></div>
  <div class="stamp-preview" id="stampPreviewBox"><span id="stampHint">이름을 입력하면 미리보기가 나타납니다</span></div>
  <button class="secondary" id="stampSave" disabled>내 도장에 추가</button>
 </section>
</div>
<div class="stamp-options">
 <label class="stamp-field size">크기 <input type="range" id="stampSize" min="28" max="220" step="2" value="${size}"><output id="stampSizeOut"></output></label>
 <label class="stamp-field size">기울기 <input type="range" id="stampAngle" min="-20" max="20" step="1" value="${angle}"><output id="stampAngleOut"></output></label>
 ${multiPage ? '<label class="stamp-check"><input type="checkbox" id="stampAll"> 모든 페이지 같은 자리에 찍기 <small>(간인·계약서)</small></label>' : ''}
</div>
<div class="stamp-msg" id="stampMsg" role="status"></div>
<div class="dialog-actions"><button class="secondary" value="cancel">취소</button><button class="primary" id="stampUse" disabled>이 도장 찍기</button></div>`;
    document.body.append(d);
    const $ = s => d.querySelector(s);
    const finish = v => { if (done) return; done = true; resolve(v); d.close(); d.remove(); };
    const say = (m, bad = false) => { const el = $('#stampMsg'); el.textContent = m || ''; el.classList.toggle('bad', bad); };
    const outputs = () => { $('#stampSizeOut').textContent = `${Math.round(size * 0.2646)}mm`; $('#stampAngleOut').textContent = `${angle}°`; };
    function grid() {
      const items = list(), all = temp ? [temp, ...items] : items;
      $('#stampGrid').innerHTML = all.length ? all.map(s => `<div class="stamp-item ${chosen?.id === s.id ? 'on' : ''}"><button class="stamp-thumb" data-id="${esc(s.id)}" title="${esc(s.label || '도장')}"><img src="${s.src}" alt="${esc(s.label || '도장')}" style="transform:rotate(${angle}deg)"></button>${s === temp ? '<span class="stamp-tag">이번만</span>' : `<button class="stamp-del" data-del="${esc(s.id)}" aria-label="${esc(s.label || '도장')} 삭제" title="삭제">×</button>`}<small>${esc(s.label || '')}</small></div>`).join('') : '<p class="stamp-empty">아직 도장이 없습니다. 위에서 도장 파일을 넣거나 오른쪽에서 이름으로 만드세요.</p>';
      $('#stampUse').disabled = !chosen;
    }
    async function addFiles(files) {
      const f = [...files].find(x => /^image\//.test(x.type) || /\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(x.name));
      if (!f) return say('이미지 파일(PNG·JPG·SVG)을 넣어 주세요.', true);
      try {
        say('도장 파일을 정리하는 중…');
        const r = await fromImage(f), label = f.name.replace(/\.[^.]+$/, '');
        if ($('#stampKeep').checked) { chosen = add({src: r.src, label}); temp = null; }
        else { temp = chosen = {id: 'temp', src: r.src, label}; }
        if ($('#stampKeep').checked && !list().some(s => s.id === chosen.id)) { temp = chosen = {id: 'temp', src: r.src, label}; say('기기 저장 공간이 부족해 이번에만 사용합니다.', true); }
        else say(r.stripped ? `‘${label}’ 도장을 넣었습니다. 흰 배경을 지웠습니다.` : `‘${label}’ 도장을 넣었습니다(투명 배경 그대로).`);
        grid(); $('#stampUse').focus();
      } catch (e) { say(e.message, true); }
    }
    let preview = null, previews = [], kind = 'personal', seq = 0, timer = 0;
    const hint = m => { $('#stampPreviewBox').innerHTML = `<span id="stampHint">${esc(m)}</span>`; };
    function showPreviews() {
      $('#stampPreviewBox').innerHTML = previews.map((p, i) => `<button type="button" class="stamp-prev ${p === preview ? 'on' : ''}" data-i="${i}" title="${p.shape === 'square' ? '사각' : '원형'}"><img src="${p.src}" alt="도장 미리보기"></button>`).join('');
    }
    async function refresh() {
      const my = ++seq;
      const color = d.querySelector('[name=stampColor]:checked').value, fontKey = $('#stampFont').value;
      const opts = kind === 'corporate'
        ? {type: 'corporate', name: $('#stampCorp').value.trim(), title: $('#stampTitle').value.trim(), fontKey, color}
        : {type: 'personal', text: $('#stampName').value.trim(), direction: $('#stampDir').value, suffix: $('#stampSuffix').value, fontKey, color};
      const empty = kind === 'corporate' ? !opts.name || !opts.title : !opts.text;
      $('#stampSave').disabled = true;
      if (empty) { preview = null; previews = []; hint(kind === 'corporate' ? '회사 이름과 직함을 입력하면 미리보기가 나타납니다' : '이름을 입력하면 미리보기가 나타납니다'); return; }
      if (!previews.length) hint('도장을 만드는 중…');
      try {
        const out = await SEAL.make(opts);
        if (my !== seq) return;
        const keep = preview ? previews.indexOf(preview) : 0;
        previews = out; preview = out[Math.max(0, Math.min(keep, out.length - 1))];
        showPreviews(); $('#stampSave').disabled = false;
      } catch (e) { if (my === seq) { preview = null; previews = []; hint(e.message); } }
    }
    const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 180); };
    d.addEventListener('input', e => { if (e.target.closest('.stamp-make')) later(); });
    d.addEventListener('change', e => { if (e.target.matches('#stampDir, #stampSuffix, #stampFont')) refresh(); });
    d.querySelector('.stamp-tabs').onclick = e => {
      const b = e.target.closest('[data-type]'); if (!b || b.dataset.type === kind) return;
      kind = b.dataset.type; preview = null; previews = [];
      d.querySelectorAll('.stamp-tabs [data-type]').forEach(x => x.classList.toggle('on', x === b));
      d.querySelectorAll('.stamp-fields').forEach(x => x.hidden = x.dataset.for !== kind);
      if (kind === 'corporate' && $('#stampFont').value === 'solmoe') $('#stampFont').value = 'nanum';
      refresh(); (kind === 'corporate' ? $('#stampCorp') : $('#stampName')).focus();
    };
    $('#stampPreviewBox').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; preview = previews[+b.dataset.i]; showPreviews(); };
    $('#stampPreviewBox').ondblclick = e => { if (e.target.closest('[data-i]')) $('#stampSave').click(); };
    for (const id of ['#stampName', '#stampCorp', '#stampTitle']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && preview) { e.preventDefault(); $('#stampSave').click(); } });
    $('#stampSave').onclick = () => {
      if (!preview) return;
      chosen = add({src: preview.src, label: preview.label});
      if (!list().some(s => s.id === chosen.id)) { temp = chosen = {id: 'temp', src: preview.src, label: preview.label}; say('기기 저장 공간이 부족해 이번에만 사용합니다.', true); }
      else say(`‘${preview.label}’ 도장을 내 도장에 추가했습니다. 왼쪽에서 골라 찍으세요.`);
      grid();
    };
    const drop = $('#stampDrop');
    drop.onclick = e => { if (!e.target.closest('.stamp-check')) $('#stampFile').click(); };
    drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#stampFile').click(); } };
    $('#stampFile').onchange = e => { const files = [...(e.target.files || [])]; e.target.value = ''; if (files.length) addFiles(files); };
    // 끌어 놓기: 창 전체에서 받습니다(앱의 '파일 열기' 끌어 놓기와 겹치지 않게 막음)
    for (const ev of ['dragenter', 'dragover']) d.addEventListener(ev, e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); } });
    d.addEventListener('dragleave', e => { if (e.target === drop || !d.contains(e.relatedTarget)) drop.classList.remove('over'); });
    d.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
    // 붙여넣기(Ctrl+V): 캡처한 도장 이미지를 바로 넣습니다
    d.addEventListener('paste', e => { const files = [...(e.clipboardData?.files || [])]; if (files.length && !e.target.matches('input')) { e.preventDefault(); addFiles(files); } });
    $('#stampGrid').onclick = e => {
      const del = e.target.closest('[data-del]');
      if (del) { remove(del.dataset.del); if (chosen?.id === del.dataset.del) chosen = null; grid(); return; }
      const b = e.target.closest('[data-id]');
      if (!b) return;
      chosen = b.dataset.id === 'temp' ? temp : list().find(s => s.id === b.dataset.id) || null; grid();
    };
    $('#stampGrid').ondblclick = e => { if (e.target.closest('[data-id]') && chosen) $('#stampUse').click(); };
    $('#stampSize').oninput = e => { size = Number(e.target.value); outputs(); setPref('jeil-stamp-size', size); };
    $('#stampAngle').oninput = e => { angle = Number(e.target.value); outputs(); setPref('jeil-stamp-angle', angle); d.querySelectorAll('.stamp-thumb img').forEach(i => i.style.transform = `rotate(${angle}deg)`); };
    $('#stampUse').onclick = async () => {
      if (!chosen) return;
      const src = await rotated(chosen.src, angle), n = await naturalSize(src), base = await naturalSize(chosen.src);
      const width = Math.round(size * n.w / base.w); // 기울여 커진 만큼 크기를 보정
      finish({src, width, height: Math.round(width * n.h / n.w), w: n.w, h: n.h, allPages: !!$('#stampAll')?.checked});
    };
    d.querySelector('button[value=cancel]').onclick = () => finish(null);
    d.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
    if (list().length) chosen = list()[0];
    outputs(); grid(); d.showModal();
    (list().length ? $('#stampUse') : drop).focus();
  });
}

// ------------------------------------------------------------------ PDF 위에 찍기(누른 자리에 찍기)
// overlay: 주석 캔버스. 찍으면 onStamped() 호출. Esc로 취소.
export function placeOnCanvas({overlay, stamp, onStamped, onCancel, onMessage, draw = true}) {
  const host = overlay.parentElement;
  const ghost = document.createElement('img');
  ghost.src = stamp.src; ghost.className = 'stamp-ghost'; ghost.alt = '';
  host.append(ghost);
  const prev = {pe: overlay.style.pointerEvents, cursor: overlay.style.cursor};
  overlay.style.pointerEvents = 'auto'; overlay.style.cursor = 'copy';
  const scale = () => overlay.width / overlay.getBoundingClientRect().width;
  const move = e => {
    const r = overlay.getBoundingClientRect();
    ghost.style.width = stamp.width + 'px';
    ghost.style.left = (e.clientX - r.left - stamp.width / 2) + 'px';
    ghost.style.top = (e.clientY - r.top - stamp.height / 2) + 'px';
    ghost.style.display = 'block';
  };
  const click = async e => {
    e.preventDefault(); e.stopPropagation();
    const r = overlay.getBoundingClientRect(), k = scale();
    if (draw) {
      const im = new Image(); im.src = stamp.src; await im.decode();
      const w = stamp.width * k, h = stamp.height * k;
      const g = overlay.getContext('2d');
      g.save(); g.globalAlpha = 0.92;
      g.drawImage(im, (e.clientX - r.left) * k - w / 2, (e.clientY - r.top) * k - h / 2, w, h);
      g.restore();
      overlay.dataset.annotated = '1';
    }
    cleanup(); onStamped({rx: (e.clientX - r.left) / r.width, ry: (e.clientY - r.top) / r.height, rw: stamp.width / r.width});
  };
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); cleanup(); onCancel?.(); } };
  function cleanup() {
    ghost.remove();
    overlay.removeEventListener('pointermove', move); overlay.removeEventListener('click', click, true); document.removeEventListener('keydown', key, true);
    overlay.style.pointerEvents = prev.pe; overlay.style.cursor = prev.cursor;
  }
  overlay.addEventListener('pointermove', move); overlay.addEventListener('click', click, true); document.addEventListener('keydown', key, true);
  onMessage?.('찍을 자리를 누르세요. 취소: Esc');
  return cleanup;
}

// ------------------------------------------------------------------ 찍은 도장 옮기기·크기 조절·삭제
// host 안에 도장 손잡이를 그립니다. items: [{left, top, width, height}] (host의 확대 전 px 기준)
// showImage: true면 손잡이 상자 안에 도장 그림도 그립니다(PDF). false면 테두리만(한글: 문서 그림 위에 겹침).
// onCommit(i, rect) — 옮기거나 크기를 바꾼 뒤 한 번 호출, onDelete(i)
let activeLayer = null;
export function mountLayer({host, items, showImage = false, onCommit, onDelete, title = '끌어서 옮기기 · 모서리로 크기 조절 · Delete로 삭제'}) {
  host.querySelector(':scope > .stamp-layer')?.remove();
  const layer = document.createElement('div');
  layer.className = 'stamp-layer';
  host.append(layer);
  let selected = -1;
  const scale = () => (host.getBoundingClientRect().width / host.offsetWidth) || 1;
  const boxes = items.map((it, i) => {
    const el = document.createElement('div');
    el.className = 'stamp-obj' + (showImage ? ' with-image' : '');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', '도장: ' + title);
    el.title = title;
    el.innerHTML = `${showImage || it.src ? `<img src="${it.src}" alt="" draggable="false" class="${showImage ? '' : 'ghost'}">` : ''}<span class="stamp-resize" aria-hidden="true"></span><button type="button" class="stamp-x" aria-label="도장 삭제" title="도장 삭제">×</button>`;
    place(el, it);
    layer.append(el);
    let start = null;
    const down = e => {
      if (e.button > 0 || e.target.closest('.stamp-x')) return;
      e.preventDefault(); e.stopPropagation();
      select(i);
      el.setPointerCapture?.(e.pointerId);
      start = {x: e.clientX, y: e.clientY, rect: {...it}, resize: !!e.target.closest('.stamp-resize'), moved: false};
      el.classList.add('dragging');
    };
    const move = e => {
      if (!start) return;
      const k = scale(), dx = (e.clientX - start.x) / k, dy = (e.clientY - start.y) / k;
      if (Math.hypot(dx, dy) > 1) start.moved = true;
      if (start.resize) {
        const w = Math.max(16, start.rect.width + Math.max(dx, dy * start.rect.width / start.rect.height));
        it.width = w; it.height = w * start.rect.height / start.rect.width;
      } else { it.left = start.rect.left + dx; it.top = start.rect.top + dy; }
      clamp(it); place(el, it);
    };
    const up = e => {
      if (!start) return;
      el.releasePointerCapture?.(e.pointerId);
      el.classList.remove('dragging');
      const moved = start.moved; start = null;
      if (moved) onCommit?.(i, {...it});
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('click', e => e.stopPropagation());
    el.querySelector('.stamp-x').addEventListener('pointerdown', e => e.stopPropagation());
    el.querySelector('.stamp-x').addEventListener('click', e => { e.stopPropagation(); onDelete?.(i); });
    let nudgeTimer;
    el.addEventListener('keydown', e => {
      const step = e.shiftKey ? 10 : 1, map = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
      if (map[e.key]) {
        e.preventDefault(); e.stopPropagation();
        it.left += map[e.key][0]; it.top += map[e.key][1]; clamp(it); place(el, it);
        clearTimeout(nudgeTimer); nudgeTimer = setTimeout(() => onCommit?.(i, {...it}), 350);
      } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); onDelete?.(i); }
      else if (e.key === 'Escape') { el.blur(); select(-1); }
    });
    return el;
  });
  function clamp(it) {
    const W = host.offsetWidth, H = host.offsetHeight;
    it.left = Math.min(W - it.width * 0.2, Math.max(-it.width * 0.8, it.left));
    it.top = Math.min(H - it.height * 0.2, Math.max(-it.height * 0.8, it.top));
  }
  function place(el, it) { Object.assign(el.style, {left: it.left + 'px', top: it.top + 'px', width: it.width + 'px', height: it.height + 'px'}); }
  function select(i) { selected = i; boxes.forEach((b, k) => b.classList.toggle('selected', k === i)); if (i >= 0) boxes[i].focus({preventScroll: true}); }
  const outside = e => { if (!layer.contains(e.target)) select(-1); };
  document.addEventListener('pointerdown', outside, true);
  const api = {layer, select, destroy() { document.removeEventListener('pointerdown', outside, true); layer.remove(); if (activeLayer === api) activeLayer = null; }};
  activeLayer?.destroy?.();
  activeLayer = api;
  return api;
}
export function destroyLayer() { activeLayer?.destroy(); }

// PDF 도장 그리기(저장·JPG용): record.pdfStamps[page] = [{src, x, y, w, aspect}] — x·y는 가운데, w는 쪽 너비 비율
export async function drawPdfStamps(ctx, record, page, W, H) {
  for (const s of record.pdfStamps?.[page] || []) {
    const im = new Image(); im.src = s.src;
    try { await im.decode(); } catch { continue; }
    const w = s.w * W, h = s.aspect * s.w * H;
    ctx.save(); ctx.globalAlpha = 0.92; ctx.drawImage(im, s.x * W - w / 2, s.y * H - h / 2, w, h); ctx.restore();
  }
}
