// JEIL 오피스 PC 편의 기능 v1.1.0
// 테마(밝게/어둡게/시스템), 명령 찾기(Ctrl+K), 바로 가기 키 안내(F1), 문서 안 찾기·바꾸기(Ctrl+F / Ctrl+H),
// 문서 확대·축소, 앱 안 확인 창(브라우저 confirm 대체), 실행 버튼이 있는 알림.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
};
export {store, esc};
export const isMac = /Mac/.test(navigator.platform || '');
export const mod = isMac ? '⌘' : 'Ctrl';
// 브라우저는 Ctrl+N(새 창)·Ctrl+W(탭 닫기)를 막을 수 없어 웹 버전에서는 Alt를 씁니다.
export const isWeb = !!globalThis.JeilWeb?.isWeb;
export const keyNew = isWeb ? 'Alt+N' : `${mod}+N`;
export const keyHome = isWeb ? 'Alt+W' : `${mod}+W`;

// ------------------------------------------------------------------ 테마
const media = window.matchMedia?.('(prefers-color-scheme: dark)');
export function themeSetting() { return store.get('jeil-theme', 'system'); }
export function effectiveTheme() { const s = themeSetting(); return s === 'system' ? (media?.matches ? 'dark' : 'light') : s; }
export function applyTheme() {
  document.documentElement.dataset.theme = effectiveTheme();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', effectiveTheme() === 'dark' ? '#14181a' : '#183e35');
  document.dispatchEvent(new CustomEvent('jeil-theme'));
}
export function setTheme(value) { store.set('jeil-theme', value); applyTheme(); }
export function toggleTheme() { setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark'); return effectiveTheme(); }
media?.addEventListener?.('change', () => { if (themeSetting() === 'system') applyTheme(); });
applyTheme();

// ------------------------------------------------------------------ 알림
let toastTimer;
export function toast(message, {action, onAction, error = false, duration} = {}) {
  const el = document.querySelector('#toast');
  if (!el) return;
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="toast-action">${esc(action)}</button>` : ''}<button type="button" class="toast-close" aria-label="알림 닫기">×</button>`;
  el.classList.toggle('error', !!error);
  el.classList.add('show');
  el.querySelector('.toast-action')?.addEventListener('click', () => { el.classList.remove('show'); onAction?.(); });
  el.querySelector('.toast-close').addEventListener('click', () => el.classList.remove('show'));
  clearTimeout(toastTimer);
  // 오류와 실행 버튼이 있는 알림은 읽을 시간을 더 줍니다.
  toastTimer = setTimeout(() => el.classList.remove('show'), duration ?? (error ? 9000 : action ? 7000 : 3600));
}
export const looksLikeError = m => /실패|없습니다|못했|오류|않습니다|지원하지|확인해|이하의/.test(String(m));

// ------------------------------------------------------------------ 공용 대화상자
function layer(className, html) {
  const d = document.createElement('dialog');
  d.className = 'jeil-layer ' + className;
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
  return d;
}
export function confirmDialog({title, message = '', ok = '확인', cancel = '취소', danger = false}) {
  return new Promise(resolve => {
    const d = layer('confirm-dialog', `<h2>${esc(title)}</h2>${message ? `<p>${esc(message)}</p>` : ''}<div class="dialog-actions"><button class="secondary" value="no">${esc(cancel)}</button><button class="${danger ? 'danger' : 'primary'}" value="yes">${esc(ok)}</button></div>`);
    let answered = false;
    const done = v => { if (answered) return; answered = true; resolve(v); d.close(); };
    d.querySelectorAll('button').forEach(b => b.onclick = () => done(b.value === 'yes'));
    d.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    d.addEventListener('close', () => done(false));
    d.querySelector(danger ? '.secondary' : '.primary').focus();
  });
}
// 버튼 여러 개 중 하나를 고르는 창. 반환: 고른 value 또는 null
export function choiceDialog({title, message = '', choices}) {
  return new Promise(resolve => {
    const d = layer('confirm-dialog', `<h2>${esc(title)}</h2>${message ? `<p>${esc(message)}</p>` : ''}<div class="choice-list">${choices.map(c => `<button class="choice ${c.primary ? 'primary' : 'secondary'}" value="${esc(c.value)}"><strong>${esc(c.label)}</strong>${c.hint ? `<small>${esc(c.hint)}</small>` : ''}</button>`).join('')}</div><div class="dialog-actions"><button class="secondary" value="">취소</button></div>`);
    let answered = false;
    const done = v => { if (answered) return; answered = true; resolve(v || null); d.close(); };
    d.querySelectorAll('button').forEach(b => b.onclick = () => done(b.value));
    d.addEventListener('cancel', e => { e.preventDefault(); done(null); });
    d.addEventListener('close', () => done(null));
    d.querySelector('.choice.primary, .choice')?.focus();
  });
}

// ------------------------------------------------------------------ 명령 찾기 (Ctrl+K)
// items: [{id, label, hint, group, keys, icon, run}]
const normalize = s => String(s).toLowerCase().replace(/\s+/g, '');
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const initials = s => [...String(s)].map(ch => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch; }).join('');
function score(item, q) {
  if (!q) return 1;
  const label = normalize(item.label), hay = normalize(`${item.label} ${item.hint || ''} ${item.group || ''} ${item.terms || ''}`);
  if (label.startsWith(q)) return 100;
  if (label.includes(q)) return 80;
  if (hay.includes(q)) return 50;
  if (normalize(initials(item.label)).includes(q)) return 40; // 초성 검색: ㅅㄷㅁ → 새 문서
  let i = 0; for (const ch of hay) if (ch === q[i]) i++;
  return i === q.length ? 10 : 0;
}
export function palette(items, {placeholder = '명령 또는 문서 이름 검색…  (초성 검색 가능)'} = {}) {
  document.querySelector('.palette-dialog')?.close();
  const d = layer('palette-dialog', `<div class="palette-search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14 M16 16l5 5"/></svg><input id="paletteInput" placeholder="${esc(placeholder)}" aria-label="명령 검색" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div><div class="palette-list" role="listbox" id="paletteList"></div><div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 이동</span><span><kbd>Enter</kbd> 실행</span><span><kbd>${mod}</kbd><kbd>K</kbd> 열기·닫기</span></div>`);
  const input = d.querySelector('#paletteInput'), list = d.querySelector('#paletteList');
  let shown = [], cursor = 0;
  function render() {
    const q = normalize(input.value);
    shown = items.map(it => ({it, s: score(it, q)})).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 60).map(x => x.it);
    if (!q) shown.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
    cursor = Math.min(cursor, Math.max(0, shown.length - 1));
    let group = null;
    list.innerHTML = shown.length ? shown.map((it, i) => {
      const head = !q && it.group !== group ? `<div class="palette-group">${esc(group = it.group)}</div>` : '';
      return `${head}<button class="palette-item ${i === cursor ? 'active' : ''}" role="option" aria-selected="${i === cursor}" data-i="${i}">${it.icon || ''}<span class="pl">${esc(it.label)}${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</span>${it.keys ? `<kbd>${esc(it.keys)}</kbd>` : ''}</button>`;
    }).join('') : '<div class="palette-empty">일치하는 항목이 없습니다.</div>';
    list.querySelector('.active')?.scrollIntoView({block: 'nearest'});
  }
  function run(i) { const it = shown[i]; if (!it) return; d.close(); setTimeout(() => it.run(), 0); }
  input.oninput = () => { cursor = 0; render(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); cursor = Math.min(shown.length - 1, cursor + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cursor = Math.max(0, cursor - 1); render(); }
    else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(cursor); }
  };
  list.onclick = e => { const b = e.target.closest('[data-i]'); if (b) run(Number(b.dataset.i)); };
  list.onmousemove = e => { const b = e.target.closest('[data-i]'); if (b && Number(b.dataset.i) !== cursor) { cursor = Number(b.dataset.i); list.querySelectorAll('.palette-item').forEach((n, i) => n.classList.toggle('active', i === cursor)); } };
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  render(); input.focus();
}

// ------------------------------------------------------------------ 바로 가기 키 안내 (F1)
export function shortcuts() {
  const rows = [
    ['전체', [['명령 찾기', `${mod}+K`], ['파일 열기', `${mod}+O`], ['새 워드 문서', keyNew], ['저장', `${mod}+S`], ['다른 이름으로 저장', `${mod}+Shift+S`], ['내보내기 / 공유', `${mod}+E`], ['인쇄', `${mod}+P`], ['문서 목록으로', keyHome], ['밝게 / 어둡게', `${mod}+Shift+L`], ['바로 가기 키', 'F1']]],
    ['편집', [['실행 취소 / 다시 실행', `${mod}+Z / ${mod}+Y`], ['찾기', `${mod}+F`], ['바꾸기', `${mod}+H`], ['다음 / 이전 찾기', 'Enter / Shift+Enter'], ['굵게 · 기울임 · 밑줄', `${mod}+B · I · U`], ['확대 / 축소 / 100%', `${mod}+= / ${mod}+- / ${mod}+0`], ['확대·축소 (시트·한글)', `${mod}+마우스 휠`]]],
    ['스프레드시트', [['셀 이동', '방향키 · Tab · Enter'], ['범위 선택', 'Shift+방향키 · Shift+클릭 · 끌기'], ['셀 수정', 'F2 · 두 번 클릭'], ['셀 지우기', 'Delete'], ['범위 복사', `${mod}+C`], ['입력 취소', 'Esc']]],
    ['페이지 · 발표', [['이전 / 다음 페이지', 'PageUp / PageDown'], ['발표 시작 / 발표자 보기', 'F5 / Alt+F5'], ['발표 이동', '← → · Space · 번호+Enter'], ['검은 화면 / 흰 화면', 'B / W'], ['슬라이드 모두 보기 (발표자 보기)', 'G'], ['발표 종료', 'Esc']]],
  ];
  const d = layer('shortcuts-dialog', `<h2>바로 가기 키</h2><div class="shortcut-grid">${rows.map(([title, list]) => `<section><h3>${esc(title)}</h3>${list.map(([a, k]) => `<div class="shortcut-row"><span>${esc(a)}</span><kbd>${esc(k)}</kbd></div>`).join('')}</section>`).join('')}</div><div class="dialog-actions"><button class="primary" value="ok">닫기</button></div>`);
  d.querySelector('button').onclick = () => d.close();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
}

// ------------------------------------------------------------------ 찾기·바꾸기
// 워드(#paper, contenteditable)와 텍스트(#textEditor, textarea)를 지원합니다.
// 워드 문서는 CSS Highlight API로 표시만 하므로 찾는 동안 문서 내용이 바뀌지 않습니다.
let finder = null;
export function closeFind() { finder?.close(); }
export function openFind({replace = false, onChange = () => {}, onMessage = () => {}} = {}) {
  const paper = document.querySelector('#paper'), area = document.querySelector('#textEditor');
  if (!paper && !area) { onMessage('찾기는 워드·텍스트 문서에서 사용할 수 있습니다. 다른 형식은 명령 찾기(Ctrl+K)를 이용하세요.'); return false; }
  if (finder?.el.isConnected) { finder.show(replace); return true; }
  const el = document.createElement('div');
  el.className = 'find-bar';
  el.setAttribute('role', 'search');
  el.innerHTML = `<div class="find-row"><input id="findInput" placeholder="찾을 내용" aria-label="찾을 내용" autocomplete="off"><span id="findCount" class="find-count">0/0</span><button class="tool" id="findPrev" title="이전 (Shift+Enter)" aria-label="이전 찾기">↑</button><button class="tool" id="findNext" title="다음 (Enter)" aria-label="다음 찾기">↓</button><label class="find-opt"><input type="checkbox" id="findCase"> 대/소문자</label><button class="tool" id="findToggle" title="바꾸기 열기 (${mod}+H)">바꾸기</button><button class="tool" id="findClose" aria-label="찾기 닫기" title="닫기 (Esc)">×</button></div><div class="find-row replace-row" hidden><input id="replaceInput" placeholder="바꿀 내용" aria-label="바꿀 내용" autocomplete="off"><button class="tool" id="replaceOne">바꾸기</button><button class="tool" id="replaceAll">모두 바꾸기</button></div>`;
  const host = document.querySelector('.editor') || document.body;
  host.append(el);
  // 도구 모음·안내 줄 바로 아래 오른쪽에 띄워 서식 도구를 가리지 않게 합니다.
  const anchorEl = ['.notice-wrap:not(.collapsed)', '#toolbar', '.editor-head'].map(q => document.querySelector(q)).find(n => n?.offsetHeight);
  el.style.top = Math.round((anchorEl?.getBoundingClientRect().bottom ?? 100) + 10) + 'px';
  const $ = s => el.querySelector(s), input = $('#findInput'), repl = $('#replaceInput');
  let matches = [], current = -1;
  const caseOn = () => $('#findCase').checked;
  const supportsHighlight = typeof Highlight !== 'undefined' && CSS.highlights;

  function textNodes() {
    const out = [], walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) out.push(n);
    return out;
  }
  function search() {
    const q = input.value;
    matches = [];
    if (q) {
      const needle = caseOn() ? q : q.toLowerCase();
      if (area) {
        const hay = caseOn() ? area.value : area.value.toLowerCase();
        for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) matches.push({start: i, end: i + q.length});
      } else {
        // 문단 경계를 넘지 않는 범위에서 텍스트 노드를 이어 붙여 찾습니다.
        const nodes = textNodes(), starts = [];
        let joined = '';
        for (const n of nodes) { starts.push(joined.length); joined += n.data; }
        const hay = caseOn() ? joined : joined.toLowerCase();
        const locate = offset => { let lo = 0, hi = nodes.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; } return [nodes[lo], offset - starts[lo]]; };
        for (let i = hay.indexOf(needle); i >= 0 && matches.length < 5000; i = hay.indexOf(needle, i + needle.length)) {
          const [sn, so] = locate(i), [en, eo] = locate(i + q.length - 1);
          const r = document.createRange(); r.setStart(sn, so); r.setEnd(en, eo + 1); matches.push(r);
        }
      }
    }
    if (current >= matches.length) current = matches.length - 1;
    if (current < 0 && matches.length) current = 0;
    paint();
  }
  function paint() {
    $('#findCount').textContent = matches.length ? `${current + 1}/${matches.length}` : (input.value ? '없음' : '0/0');
    el.classList.toggle('no-match', !!input.value && !matches.length);
    if (area) {
      const m = matches[current];
      if (m) { area.setSelectionRange(m.start, m.end); const line = area.value.slice(0, m.start).split('\n').length; area.scrollTop = Math.max(0, (line - 4) * parseFloat(getComputedStyle(area).lineHeight || 20)); }
      return;
    }
    if (supportsHighlight) {
      CSS.highlights.set('jeil-find', new Highlight(...matches));
      CSS.highlights.set('jeil-find-current', matches[current] ? new Highlight(matches[current]) : new Highlight());
    }
    const r = matches[current];
    if (r) { const box = r.getBoundingClientRect(), scroller = paper.closest('.workspace'); if (scroller && (box.top < 140 || box.bottom > innerHeight - 60)) scroller.scrollBy({top: box.top - innerHeight / 3, behavior: 'smooth'}); }
  }
  function step(dir) { if (!matches.length) return; current = (current + dir + matches.length) % matches.length; paint(); }
  function replaceOne() {
    if (!matches.length) return;
    const value = repl.value;
    if (area) {
      const m = matches[current];
      area.setRangeText(value, m.start, m.end, 'end');
    } else {
      if (paper.contentEditable !== 'true') { onMessage('편집 모드에서 바꿀 수 있습니다.'); return; }
      const r = matches[current]; r.deleteContents(); if (value) r.insertNode(document.createTextNode(value)); paper.normalize();
    }
    onChange(); search();
  }
  function replaceAll() {
    if (!matches.length) return;
    const count = matches.length, value = repl.value;
    if (area) {
      const q = input.value, flags = caseOn() ? 'g' : 'gi';
      area.value = area.value.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags), () => value);
    } else {
      if (paper.contentEditable !== 'true') { onMessage('편집 모드에서 바꿀 수 있습니다.'); return; }
      for (const r of [...matches].reverse()) { r.deleteContents(); if (value) r.insertNode(document.createTextNode(value)); }
      paper.normalize();
    }
    onChange(); search(); onMessage(`${count}곳을 바꿨습니다.`);
  }
  input.oninput = () => { current = 0; search(); };
  $('#findCase').onchange = search;
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); step(e.shiftKey ? -1 : 1); } };
  repl.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); replaceOne(); } };
  $('#findPrev').onclick = () => step(-1); $('#findNext').onclick = () => step(1);
  $('#replaceOne').onclick = replaceOne; $('#replaceAll').onclick = replaceAll;
  $('#findToggle').onclick = () => { const row = $('.replace-row'); row.hidden = !row.hidden; if (!row.hidden) repl.focus(); };
  $('#findClose').onclick = () => finder.close();
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); finder.close(); } });
  const observer = paper ? new MutationObserver(() => { if (!el.contains(document.activeElement)) return; }) : null;
  const refresh = () => { if (finder?.el.isConnected && input.value) search(); };
  paper?.addEventListener('input', refresh); area?.addEventListener('input', refresh);
  finder = {
    el,
    show(withReplace) {
      $('.replace-row').hidden = !withReplace && $('.replace-row').hidden;
      if (withReplace) $('.replace-row').hidden = false;
      const sel = area ? area.value.slice(area.selectionStart, area.selectionEnd) : String(getSelection());
      if (sel && sel.length < 200 && !sel.includes('\n')) input.value = sel;
      input.focus(); input.select(); search();
    },
    close() {
      if (supportsHighlight) { CSS.highlights.delete('jeil-find'); CSS.highlights.delete('jeil-find-current'); }
      observer?.disconnect(); paper?.removeEventListener('input', refresh); area?.removeEventListener('input', refresh);
      el.remove(); finder = null; (area || paper)?.focus();
    },
  };
  finder.show(replace);
  return true;
}

// ------------------------------------------------------------------ 문서 확대·축소 (워드·텍스트)
export function zoomLevel() { return store.get('jeil-doc-zoom', 1); }
export function applyZoom() {
  const z = zoomLevel();
  document.documentElement.style.setProperty('--doc-zoom', z);
  const label = document.querySelector('#zoomLabel');
  if (label) label.textContent = Math.round(z * 100) + '%';
}
export function zoomDoc(action) {
  // 시트·한글·PDF는 자체 확대 버튼을 누릅니다.
  const map = {in: ['#sheetPlus', '#hwpPlus', '[data-pdf-zoom="in"]'], out: ['#sheetMinus', '#hwpMinus', '[data-pdf-zoom="out"]'], reset: ['#sheetReset', '#hwpFit', '[data-pdf-zoom="fit"]']}[action];
  const native = map.map(s => document.querySelector(s)).find(Boolean);
  if (native) { native.click(); return; }
  const z = zoomLevel(), steps = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const next = action === 'reset' ? 1 : action === 'in' ? steps.find(s => s > z + 0.001) ?? 3 : [...steps].reverse().find(s => s < z - 0.001) ?? 0.5;
  store.set('jeil-doc-zoom', next); applyZoom();
}

// 대화상자를 연 뒤 원래 입력 위치(워드 커서 등)로 돌아가도록 선택 영역을 기억합니다.
export async function withFocusRestore(fn) {
  const sel = getSelection(), range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null, el = document.activeElement;
  try { return await fn(); }
  finally { try { el?.focus?.({preventScroll: true}); if (range) { sel.removeAllRanges(); sel.addRange(range); } } catch {} }
}
