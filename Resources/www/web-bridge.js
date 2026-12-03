// JEIL 오피스 웹 버전 연결부 v1.1.0
// 브라우저에서 PC 앱(window.JeilDesktop)과 같은 방식으로 동작하게 합니다.
// - 크롬·엣지 등(File System Access API 지원): 파일 열기 창으로 연 파일은 Ctrl+S로 원본에 바로 저장,
//   처음 만든 문서·내보내기는 '저장 위치 선택' 창. 연 파일 정보는 브라우저 안(IndexedDB)에만 보관합니다.
// - 그 밖의 브라우저(파이어폭스·사파리): 이 연결부를 쓰지 않고 기존처럼 '다운로드'로 저장합니다.
// - PC 앱(Electron)·안드로이드 앱 안에서는 아무 일도 하지 않습니다.
(function () {
  'use strict';
  const inApp = !!(window.JeilDesktop || window.JeilNative || /Electron/.test(navigator.userAgent));
  window.JeilWeb = {isWeb: !inApp && /^https?:$/.test(location.protocol)};
  if (!window.JeilWeb.isWeb) return;

  // 오프라인 사용: 서비스 워커가 앱 파일을 보관합니다(문서 내용은 보관하지 않음).
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }

  let forced = null;
  try { forced = localStorage.getItem('jeil-web-bridge'); } catch {}
  const supported = 'showOpenFilePicker' in window && 'showSaveFilePicker' in window;
  // 자동 시험(webdriver) 중에는 기본 다운로드 저장을 쓰고, 'on'으로 강제할 수 있습니다.
  if (!supported || forced === 'off' || (navigator.webdriver && forced !== 'on')) return;

  // ------------------------------------------------------------ 파일 핸들 보관
  let dbPromise;
  const db = () => dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('jeil-web-handles', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('handles');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const memory = new Map();
  async function putHandle(handle) {
    for (const [token, h] of memory) if (await h.isSameEntry?.(handle).catch(() => false)) return token;
    const token = crypto.randomUUID();
    memory.set(token, handle);
    try { const d = await db(); await new Promise((res, rej) => { const tx = d.transaction('handles', 'readwrite'); tx.objectStore('handles').put(handle, token); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch {}
    return token;
  }
  async function getHandle(token) {
    if (!token) return null;
    if (memory.has(token)) return memory.get(token);
    try {
      const d = await db();
      const h = await new Promise((res, rej) => { const r = d.transaction('handles').objectStore('handles').get(token); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      if (h) memory.set(token, h);
      return h || null;
    } catch { return null; }
  }
  async function writable(handle) {
    const opts = {mode: 'readwrite'};
    if ((await handle.queryPermission?.(opts)) === 'granted') return true;
    return (await handle.requestPermission?.(opts)) === 'granted';
  }
  async function write(handle, bytes) {
    const w = await handle.createWritable(); // 브라우저가 임시 파일에 쓴 뒤 닫을 때 교체합니다.
    try { await w.write(bytes); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; }
  }
  function download(name, bytes) {
    const url = URL.createObjectURL(new Blob([bytes]));
    const a = Object.assign(document.createElement('a'), {href: url, download: name});
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const extOf = name => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
  const MIME = {hwp: 'application/x-hwp', hwpx: 'application/hwp+zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', html: 'text/html', jpg: 'image/jpeg', zip: 'application/zip'};

  // 설치한 웹 앱(PWA)에서 탐색기 '연결 프로그램'으로 연 파일도 받습니다.
  const queued = [];
  let openHandler = null;
  const deliver = async item => (openHandler ? openHandler(item) : queued.push(item));
  async function fromHandle(h) {
    const file = await h.getFile();
    return {name: file.name, mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()), token: await putHandle(h), modified: file.lastModified};
  }
  window.launchQueue?.setConsumer(async params => { for (const h of params.files || []) if (h.kind === 'file') await deliver(await fromHandle(h)); });
  window.JeilDesktop = {
    version: '1.2.1-web',
    web: true,
    ready() {}, flushed() {}, setTitle() {},
    onOpenFile(fn) { openHandler = fn; queued.splice(0).forEach(item => fn(item)); },
    onCommand() {},
    tokenForFile: async () => null,
    async openDialog() {
      let handles;
      try {
        handles = await showOpenFilePicker({multiple: true, types: [{description: '지원하는 문서', accept: {'application/octet-stream': ['.hwp', '.hwpx', '.docx', '.xlsx', '.xls', '.csv', '.tsv', '.pptx', '.pdf', '.txt', '.md', '.html', '.htm', '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif']}}], excludeAcceptAllOption: false});
      } catch (e) { if (e.name !== 'AbortError') document.querySelector('#fileInput')?.click(); return; }
      for (const h of handles) await deliver(await fromHandle(h));
    },
    // 반환: false(취소) 또는 {saved, token, name, direct}
    async saveFile(name, bytes, options = {}) {
      const known = await getHandle(options?.token);
      if (options?.overwrite && known && extOf(known.name) === extOf(name)) {
        try {
          if (await writable(known)) { await write(known, bytes); return {saved: true, token: options.token, name: known.name, direct: true}; }
        } catch (e) { if (e.name === 'NotAllowedError') throw Error('파일 쓰기 권한이 없습니다. 다른 이름으로 저장(Ctrl+Shift+S)을 이용하세요.'); throw e; }
      }
      const ext = extOf(name);
      let handle;
      try {
        handle = await showSaveFilePicker({suggestedName: name.replace(/[\\/:*?"<>|]/g, '_'), ...(known ? {startIn: known} : {}), types: ext ? [{description: ext.toUpperCase(), accept: {[MIME[ext] || 'application/octet-stream']: ['.' + ext]}}] : []});
      } catch (e) {
        if (e.name === 'AbortError') return false;
        // 사용자 동작이 끊겨 저장 창을 열 수 없으면 다운로드로 대신 저장합니다.
        download(name, bytes);
        return {saved: true, name, direct: false};
      }
      await write(handle, bytes);
      return {saved: true, token: await putHandle(handle), name: handle.name, direct: false};
    },
  };
})();
