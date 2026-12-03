// 스프레드시트 표시·편집 v1.1.0
// v1.0.7 대비: PC에서는 바로 셀 편집 모드로 열리고, 사용 영역 바깥에도 빈 셀을 보여 주어
// 새 시트에서 원하는 칸을 바로 누를 수 있습니다. 방향키·Tab·Enter 이동, 입력하면 바로 덮어쓰기,
// F2/두 번 클릭 수정, Delete로 지우기, Shift+클릭·드래그 범위 선택, 범위 복사(Ctrl+C),
// 상태 표시줄의 합계·평균·개수 표시를 지원합니다.
import {cellCSS} from './ooxml-style.js';
import {panel} from './format-tools.js';
import {createPanZoom} from './panzoom.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const MAX_ROWS = 500, MAX_COLS = 52;
let active;
export function dispose() { active?.destroy(); active = null; }

export function mount({sheet, book, index, utils, value, onChange, onRefresh, onMessage, selected = 'A1', onStyleChange = () => {}, doc = document}) {
  dispose();
  const $ = s => doc.querySelector(s), range = utils.decode_range(sheet['!ref'] || 'A1');
  const desktop = !!doc.defaultView?.matchMedia?.('(pointer:fine)').matches;
  const usedRows = Math.min(MAX_ROWS, Math.max(1, range.e.r + 1)), usedCols = Math.min(MAX_COLS, Math.max(1, range.e.c + 1));
  // PC에서는 사용 영역 + 여유 행·열을 함께 그려 빈 셀을 바로 선택할 수 있게 합니다.
  const rows = desktop ? Math.min(MAX_ROWS, Math.max(usedRows + 20, 60)) : usedRows;
  const cols = desktop ? Math.min(MAX_COLS, Math.max(usedCols + 4, 26)) : usedCols;
  let addr = selected, editing = false, typing = false, anchor = null, dragging = false;
  const btn = (label, attr) => `<button class="tool" ${attr}>${label}</button>`;
  $('#toolbar').innerHTML = btn('보기 / 확대', 'id="sheetView"') + btn('셀 편집', 'id="sheetEdit"') + '<span class="sep"></span>' +
    btn('−', 'id="sheetMinus" aria-label="시트 축소" title="축소 (Ctrl+휠)"') + '<span id="sheetScale" class="zoom-label">100%</span>' +
    btn('+', 'id="sheetPlus" aria-label="시트 확대" title="확대 (Ctrl+휠)"') + btn('가로 맞춤', 'id="sheetFit"') + btn('전체 맞춤', 'id="sheetAll"') + btn('100%', 'id="sheetReset"') +
    '<span class="sheet-edit-tools" hidden><span class="sep"></span>' + btn('+ 행', 'data-action="add-row"') + btn('+ 열', 'data-action="add-col"') +
    btn('+ 시트', 'data-action="add-sheet"') + btn('시트 이름', 'data-action="rename-sheet"') + '</span>';
  const widths = Array.from({length: cols}, (_, c) => {
    const x = sheet['!cols']?.[c];
    return x?.hidden ? 0 : Math.min(500, Math.max(35, x?.wpx || x?.wch * 7 || x?.width * 7 || (desktop ? 96 : 112)));
  });
  const heights = Array.from({length: rows}, (_, r) => {
    const x = sheet['!rows']?.[r];
    return x?.hidden ? 0 : Math.min(400, Math.max(25, x?.hpx || x?.hpt * 4 / 3 || (desktop ? 27 : 31)));
  });
  const covered = new Set(), merges = new Map();
  for (const m of sheet['!merges'] || []) {
    if (m.s.r >= rows || m.s.c >= cols) continue;
    const endR = Math.min(rows - 1, m.e.r), endC = Math.min(cols - 1, m.e.c);
    merges.set(`${m.s.r}:${m.s.c}`, {rs: endR - m.s.r + 1, cs: endC - m.s.c + 1});
    for (let r = m.s.r; r <= endR; r++) for (let c = m.s.c; c <= endC; c++) if (r !== m.s.r || c !== m.s.c) covered.add(`${r}:${c}`);
  }
  const width = 46 + widths.reduce((a, b) => a + b, 0), height = 31 + heights.reduce((a, b) => a + b, 0);
  const pad = (r, c) => (r >= usedRows || c >= usedCols) ? ' data-pad' : '';
  $('#editorBody').innerHTML = `<div class="formula-bar" hidden><span id="cellAddress">${esc(addr)}</span><span class="fx">ƒx</span><input id="formula" aria-label="셀 값 또는 수식" placeholder="값 또는 =SUM(A1:A5)" autocomplete="off"></div>` +
    `<div class="workspace sheet-area document-viewport"><div class="document-spacer"><div class="document-scaled" style="width:${width}px"><table class="sheet-grid jeil-sheet" style="width:${width}px">` +
    `<colgroup><col style="width:46px">${widths.map((w, c) => `<col style="width:${w}px"${c >= usedCols ? ' data-pad' : ''}>`).join('')}</colgroup>` +
    `<thead><tr style="height:31px"><th class="corner"></th>${widths.map((w, c) => `<th data-col="${c}" ${w ? '' : 'hidden'}${c >= usedCols ? ' data-pad' : ''}>${utils.encode_col(c)}</th>`).join('')}</tr></thead>` +
    `<tbody>${heights.map((h, r) => `<tr style="height:${h}px" ${h ? '' : 'hidden'}${r >= usedRows ? ' data-pad' : ''}><th data-row="${r}">${r + 1}</th>${widths.map((w, c) => {
      if (covered.has(`${r}:${c}`)) return '';
      const a = utils.encode_cell({r, c}), m = merges.get(`${r}:${c}`), cell = sheet[a];
      let v = value(sheet, a);
      if (typeof v === 'boolean') v = v ? 'TRUE' : 'FALSE';
      if (cell?.z && typeof v === 'number') try { v = utils.format_cell({...cell, v, w: undefined}); } catch {}
      const numeric = typeof v === 'number' || (cell?.t === 'n' && v !== '');
      return `<td tabindex="-1" contenteditable="false" spellcheck="false" style="${esc(cellCSS(cell))}" data-cell="${a}" aria-label="${a}"${numeric ? ' class="num"' : ''} ${w ? '' : 'hidden'} ${m ? `rowspan="${m.rs}" colspan="${m.cs}"` : ''}${pad(r, c)}>${esc(v)}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div></div></div>` +
    `<div class="sheet-tabs">${book.SheetNames.map((n, i) => `<button data-sheet="${i}" class="${i === index ? 'active' : ''}">${esc(n)}</button>`).join('')}<button class="sheet-add" data-action="add-sheet" title="시트 추가" aria-label="시트 추가">+</button><span id="selectionStats" class="selection-stats" aria-live="polite"></span></div>`;
  const view = $('.document-viewport'), content = $('.document-scaled'), spacer = $('.document-spacer');
  const pan = createPanZoom({viewport: view, content, spacer, onScale: s => $('#sheetScale').textContent = `${Math.round(s * 100)}%`});
  pan.size(Math.max(width, content.scrollWidth), Math.max(height, content.scrollHeight)); pan.enable(true);
  const cellEl = a => $(`[data-cell="${a}"]`);
  const pos = a => utils.decode_cell(a);

  // ------------------------------------------------------------ 범위 선택
  function rangeBounds() {
    const a = pos(anchor || addr), b = pos(addr);
    return {r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r), c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c)};
  }
  function rangeCells() {
    const {r0, r1, c0, c1} = rangeBounds(), list = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) list.push(utils.encode_cell({r, c}));
    return list;
  }
  function paintRange() {
    doc.querySelectorAll('.in-range').forEach(n => n.classList.remove('in-range'));
    doc.querySelectorAll('.hdr-on').forEach(n => n.classList.remove('hdr-on'));
    const {r0, r1, c0, c1} = rangeBounds(), many = r0 !== r1 || c0 !== c1;
    for (let c = c0; c <= c1; c++) $(`th[data-col="${c}"]`)?.classList.add('hdr-on');
    for (let r = r0; r <= r1; r++) $(`th[data-row="${r}"]`)?.classList.add('hdr-on');
    if (many) for (const a of rangeCells()) cellEl(a)?.classList.add('in-range');
    // 엑셀처럼 선택한 셀들의 합계·평균·개수를 보여 줍니다.
    const stats = $('#selectionStats');
    if (!stats) return;
    const nums = [];
    let filled = 0;
    for (const a of rangeCells()) {
      const v = value(sheet, a);
      if (v !== '' && v != null) filled++;
      if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
    }
    const fmt = n => (Math.round(n * 1e6) / 1e6).toLocaleString(window.JeilI18n?.locale || 'ko-KR', {maximumFractionDigits: 6});
    stats.textContent = (many || nums.length) && filled
      ? (nums.length ? `합계 ${fmt(nums.reduce((s, x) => s + x, 0))} · 평균 ${fmt(nums.reduce((s, x) => s + x, 0) / nums.length)} · ` : '') + `개수 ${filled}`
      : '';
  }
  function select(a, extend = false) {
    const el = cellEl(a);
    if (!el) return;
    if (!extend) anchor = null; else anchor ??= addr;
    if (el !== doc.activeElement) el.focus({preventScroll: false}); else onFocus(el);
    paintRange();
  }
  function moveBy(dr, dc, extend = false) {
    const p = pos(addr);
    let r = Math.max(0, Math.min(rows - 1, p.r + dr)), c = Math.max(0, Math.min(cols - 1, p.c + dc));
    if (!extend) anchor = null; else anchor ??= addr;
    let next = utils.encode_cell({r, c});
    // 병합으로 가려진 셀은 건너뜁니다.
    for (let guard = 0; !cellEl(next) && guard < 60; guard++) {
      r = Math.max(0, Math.min(rows - 1, r + dr)); c = Math.max(0, Math.min(cols - 1, c + dc));
      next = utils.encode_cell({r, c});
      if (!dr && !dc) break;
    }
    commit(cellEl(addr));
    addr = next;
    const el = cellEl(next);
    el?.focus();
    el?.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
    paintRange();
  }

  // ------------------------------------------------------------ 모드 전환
  function mode(edit) {
    doc.activeElement?.blur(); editing = edit;
    doc.querySelectorAll('[data-cell]').forEach(c => { c.contentEditable = String(edit); c.tabIndex = edit ? 0 : -1; });
    $('.formula-bar').hidden = !edit; $('.sheet-edit-tools').hidden = !edit;
    $('#sheetView').classList.toggle('active', !edit); $('#sheetEdit').classList.toggle('active', edit);
    $('#sheetView').setAttribute('aria-pressed', String(!edit)); $('#sheetEdit').setAttribute('aria-pressed', String(edit));
    pan.enable(!edit);
    const note = $('.notice');
    if (note) note.textContent = edit
      ? '셀을 누르고 바로 입력하세요. 방향키·Tab·Enter로 이동, F2 또는 두 번 클릭으로 수정, Delete로 지우기, Shift+클릭으로 범위를 선택합니다. Ctrl+휠: 확대·축소'
      : '마우스로 끌어 이동하고 Ctrl+휠 또는 두 손가락으로 확대·축소합니다. 전체 맞춤은 사용 영역을 한 화면에 맞춥니다. 차트·매크로·삽입 사진은 표시되지 않을 수 있습니다.';
  }
  $('#sheetView').onclick = () => mode(false); $('#sheetEdit').onclick = () => mode(true);
  $('#sheetMinus').onclick = () => pan.zoom(pan.scale / 1.25); $('#sheetPlus').onclick = () => pan.zoom(pan.scale * 1.25);
  $('#sheetFit').onclick = () => pan.fit(); $('#sheetAll').onclick = () => pan.fit(true); $('#sheetReset').onclick = () => pan.zoom(1);

  const formatting = panel({container: $('.sheet-edit-tools'), prefix: 'sheet', onMessage, onChange(key, val) {
    const targets = anchor ? rangeCells() : [addr];
    for (const a of targets) {
      const c = sheet[a] ??= {t: 's', v: ''};
      c.s ??= {}; c.s.font ??= {}; c.s.alignment ??= {};
      if (key === 'align') c.s.alignment.horizontal = val;
      else if (key === 'color') c.s.font.color = {rgb: val.slice(1)};
      else c.s.font[({font: 'name', size: 'sz'})[key] || key] = val;
      const el = cellEl(a); if (el) el.style.cssText = cellCSS(c);
    }
    onStyleChange();
  }});

  // ------------------------------------------------------------ 셀 입력
  function onFocus(cell) {
    if (!editing) return;
    addr = cell.dataset.cell; typing = false;
    $('#cellAddress').textContent = anchor && anchor !== addr ? `${anchor}:${addr}` : addr;
    const c = sheet[addr];
    formatting.sync({font: c?.s?.font?.name, size: c?.s?.font?.sz, color: c?.s?.font?.color?.rgb ? '#' + c.s.font.color.rgb.slice(-6) : '#000000',
      bold: c?.s?.font?.bold, italic: c?.s?.font?.italic, underline: c?.s?.font?.underline, strike: c?.s?.font?.strike, align: c?.s?.alignment?.horizontal});
    $('#formula').value = c?.f ? '=' + c.f : String(c?.v ?? '');
    cell.dataset.before = cell.textContent;
  }
  // 화면에 보일 값(수식 결과·표시 형식 적용)
  function display(a) {
    const cell = sheet[a];
    let v = value(sheet, a);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (cell?.z && typeof v === 'number') try { return utils.format_cell({...cell, v, w: undefined}); } catch {}
    return String(v ?? '');
  }
  function commit(cell) {
    if (!cell) return;
    typing = false;
    if (cell.dataset.before !== undefined && cell.textContent !== cell.dataset.before) {
      const a = cell.dataset.cell;
      onChange(a, cell.textContent);
      onRefresh();
      // onRefresh는 입력 중인(포커스된) 셀을 건너뛰므로 확정한 셀은 여기서 계산 결과로 바꿉니다.
      cell.textContent = display(a);
      cell.classList.toggle('num', typeof value(sheet, a) === 'number');
      cell.dataset.before = cell.textContent;
      if (doc.activeElement === cell) $('#formula').value = sheet[a]?.f ? '=' + sheet[a].f : String(sheet[a]?.v ?? '');
    }
  }
  function placeCaretEnd(el) {
    const sel = doc.getSelection(), r = doc.createRange();
    r.selectNodeContents(el); r.collapse(false); sel.removeAllRanges(); sel.addRange(r);
  }
  function clearRange() {
    for (const a of rangeCells()) {
      const el = cellEl(a);
      if (sheet[a] != null || el?.textContent) onChange(a, '');
      if (el) { el.textContent = ''; el.dataset.before = ''; el.classList.remove('num'); }
    }
    onRefresh(); $('#formula').value = ''; paintRange();
  }
  async function copyRange() {
    const {r0, r1, c0, c1} = rangeBounds(), lines = [];
    for (let r = r0; r <= r1; r++) { const row = []; for (let c = c0; c <= c1; c++) row.push(cellEl(utils.encode_cell({r, c}))?.textContent ?? ''); lines.push(row.join('\t')); }
    try { await navigator.clipboard.writeText(lines.join('\n')); onMessage(`${(r1 - r0 + 1) * (c1 - c0 + 1)}개 셀을 복사했습니다.`); } catch { onMessage('클립보드에 복사하지 못했습니다.'); }
  }

  const cells = [...doc.querySelectorAll('[data-cell]')];
  for (const cell of cells) {
    cell.onfocus = () => onFocus(cell);
    cell.onblur = () => { if (!editing) return; commit(cell); };
    cell.ondblclick = () => { if (!editing) return; typing = true; placeCaretEnd(cell); };
    cell.onmousedown = e => {
      if (!editing || e.button !== 0) return;
      if (e.shiftKey) { e.preventDefault(); anchor ??= addr; commit(cellEl(addr)); addr = cell.dataset.cell; cell.focus(); onFocus(cell); paintRange(); return; }
      if (doc.activeElement === cell && typing) return;
      anchor = null; dragging = true;
    };
    cell.onmouseenter = e => {
      if (!dragging || !editing || !(e.buttons & 1) || cell.dataset.cell === addr) return;
      anchor ??= addr; addr = cell.dataset.cell; paintRange();
      $('#cellAddress').textContent = `${anchor}:${addr}`;
    };
    cell.onclick = () => { if (editing && !anchor) paintRange(); };
    cell.onkeydown = e => {
      if (!editing || e.isComposing) return;
      const key = e.key;
      if (key === 'Enter') { e.preventDefault(); moveBy(e.shiftKey ? -1 : 1, 0); return; }
      if (key === 'Tab') { e.preventDefault(); moveBy(0, e.shiftKey ? -1 : 1); return; }
      if (key === 'Escape' && typing) { e.preventDefault(); cell.textContent = cell.dataset.before ?? ''; typing = false; return; }
      if (key === 'F2') { e.preventDefault(); typing = true; placeCaretEnd(cell); return; }
      if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'c' && !typing && anchor) { e.preventDefault(); copyRange(); return; }
      if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'a' && !typing) { e.preventDefault(); anchor = 'A1'; addr = utils.encode_cell({r: usedRows - 1, c: usedCols - 1}); paintRange(); return; }
      if (!typing) {
        const arrows = {ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1]};
        if (arrows[key]) { e.preventDefault(); moveBy(...arrows[key], e.shiftKey); return; }
        if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); clearRange(); return; }
        // 셀을 선택한 상태에서 글자를 누르면 기존 내용을 지우고 새로 입력합니다(엑셀과 동일).
        if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { anchor = null; paintRange(); cell.textContent = ''; typing = true; }
      }
    };
    cell.addEventListener('compositionstart', () => { if (!typing && editing) { anchor = null; cell.textContent = ''; typing = true; } });
    cell.oninput = () => { typing = true; $('#formula').value = cell.textContent; };
    cell.onpaste = e => {
      if (!editing) return;
      e.preventDefault();
      const p = pos(cell.dataset.cell);
      e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '').split('\n').slice(0, MAX_ROWS - p.r)
        .forEach((line, r) => line.split('\t').slice(0, MAX_COLS - p.c).forEach((v, c) => onChange(utils.encode_cell({r: p.r + r, c: p.c + c}), v)));
      cell.dataset.before = cell.textContent; onRefresh();
    };
  }
  doc.addEventListener('mouseup', stopDrag);
  function stopDrag() { dragging = false; }
  // 행·열 머리글을 누르면 그 행·열 전체를 선택합니다.
  $('.jeil-sheet thead').onclick = e => {
    const th = e.target.closest('th[data-col]'); if (!th || !editing) return;
    const c = Number(th.dataset.col); anchor = utils.encode_cell({r: 0, c}); addr = utils.encode_cell({r: usedRows - 1, c}); cellEl(anchor)?.focus(); paintRange();
  };
  $('.jeil-sheet tbody').addEventListener('click', e => {
    const th = e.target.closest('th[data-row]'); if (!th || !editing) return;
    const r = Number(th.dataset.row); anchor = utils.encode_cell({r, c: 0}); addr = utils.encode_cell({r, c: usedCols - 1}); cellEl(anchor)?.focus(); paintRange();
  });
  $('#formula').onchange = e => { if (editing) { onChange(addr, e.target.value); onRefresh(); const el = cellEl(addr); if (el) el.dataset.before = el.textContent; } };
  $('#formula').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); cellEl(addr)?.focus(); moveBy(1, 0); } if (e.key === 'Escape') { e.target.blur(); cellEl(addr)?.focus(); } };

  mode(desktop);
  requestAnimationFrame(() => {
    if (!view.isConnected) return;
    if (desktop) { pan.zoom(1, 0, 0); view.scrollLeft = 0; view.scrollTop = 0; cellEl(addr)?.focus({preventScroll: true}); paintRange(); }
    else pan.fit();
  });
  if (range.e.r >= MAX_ROWS || range.e.c >= MAX_COLS) onMessage('표시는 500행·52열까지입니다. 전체 맞춤도 이 범위에 적용되며 나머지 셀은 파일에 유지됩니다.');
  let viewWidth = view.clientWidth;
  const resize = new ResizeObserver(() => {
    if (!view.isConnected) return;
    pan.size(Math.max(width, content.scrollWidth), Math.max(height, content.scrollHeight));
    if (view.clientWidth !== viewWidth) { viewWidth = view.clientWidth; if (!desktop) pan.fit(); }
  });
  resize.observe(view); resize.observe(content);
  active = {destroy() { pan.destroy(); resize.disconnect(); doc.removeEventListener('mouseup', stopDrag); }};
}
