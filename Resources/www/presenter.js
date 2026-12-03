// 발표자 보기: 현재·다음 슬라이드, 발표자 메모, 경과 시간·현재 시각, 검은/흰 화면, 슬라이드 모아 보기.
// 청중 화면(audience.html)은 같은 출처의 다른 창이며 BroadcastChannel로 슬라이드를 받습니다.
// PC 앱은 모니터가 두 대 이상이면 청중 화면을 다른 모니터에 전체 화면으로 띄웁니다.
const CH = "jeil-present";
let ctx = null,
  bc = null,
  root = null,
  mode = null, // null | "black" | "white"
  started = 0,
  pausedAt = 0,
  paused = false,
  tick = null,
  jump = "",
  jumpTimer = null,
  audience = null, // 웹: window.open 핸들
  audienceAlive = false,
  grid = false;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
const two = (n) => String(n).padStart(2, "0");
function elapsed() {
  const ms = (paused ? pausedAt : Date.now()) - started;
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return (h ? h + ":" : "") + two(Math.floor((s % 3600) / 60)) + ":" + two(s % 60);
}

export const isOpen = () => !!root;

// ctx: {slides(), index(), go(i), html(slide), title}
export async function open(c) {
  if (root) return;
  ctx = c;
  mode = null;
  grid = false;
  started = Date.now();
  paused = false;
  bc = new BroadcastChannel(CH);
  bc.onmessage = (e) => onAudience(e.data || {});
  root = document.createElement("div");
  root.id = "presenterView";
  root.className = "pv";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "발표자 보기");
  const U = c.unit || "슬라이드";
  root.innerHTML = `
<header class="pv-top">
  <div class="pv-timer"><span class="pv-label">경과</span><b id="pvElapsed">00:00</b>
    <button class="pv-btn" data-pv="pause" title="일시 정지 / 계속">❚❚</button><button class="pv-btn" data-pv="reset" title="시간 다시 재기">↺</button></div>
  <div class="pv-clock"><span class="pv-label">현재 시각</span><b id="pvClock"></b></div>
  <div class="pv-aud"><span id="pvAudState" class="pv-label">청중 화면 없음</span><button class="pv-btn" data-pv="audience" title="청중용 창을 따로 띄웁니다(프로젝터·두 번째 모니터)">청중 화면 열기</button></div>
  <button class="pv-btn pv-end" data-pv="end" title="발표 끝내기 (Esc)">발표 종료</button>
</header>
<main class="pv-main">
  <section class="pv-cur">
    <div class="pv-fit" id="pvCurrent"></div>
    <div class="pv-ctl">
      <button class="pv-btn pv-nav" data-pv="prev" title="이전 (←)">◀</button>
      <span id="pvCount" class="pv-count"></span>
      <button class="pv-btn pv-nav" data-pv="next" title="다음 (→, Space)">▶</button>
      <span class="pv-gap"></span>
      <button class="pv-btn" data-pv="black" title="청중 화면 검게 (B)">검은 화면</button>
      <button class="pv-btn" data-pv="white" title="청중 화면 하얗게 (W)">흰 화면</button>
      <button class="pv-btn" data-pv="grid" title="모든 ${U} 보기 (G)">모든 ${U}</button>
    </div>
  </section>
  <aside class="pv-side">
    <div class="pv-label">다음 ${U}</div>
    <div class="pv-next" id="pvNext"></div>
    <div class="pv-notes-head"><span class="pv-label">발표자 메모</span>
      <span><button class="pv-btn" data-pv="font-" title="메모 글자 작게">가-</button><button class="pv-btn" data-pv="font+" title="메모 글자 크게">가+</button></span></div>
    <div class="pv-notes" id="pvNotes"></div>
  </aside>
</main>
<div class="pv-grid" id="pvGrid" hidden></div>
<div class="pv-help">← → 이동 · 숫자+Enter 해당 ${U}로 · B 검은 화면 · W 흰 화면 · G 모두 보기 · Esc 종료</div>`;
  document.body.appendChild(root);
  // 안드로이드 앱은 창을 따로 띄울 수 없어 청중 화면 버튼을 숨깁니다(발표자 보기만 사용).
  if (window.JeilNative) root.querySelector(".pv-aud").hidden = true;
  document.body.classList.add("presenter");
  root.addEventListener("click", onClick);
  setNotesSize(store.get("jeil-pv-notes", 22));
  tick = setInterval(updateClock, 500);
  updateClock();
  render();
  document.documentElement.requestFullscreen?.().catch(() => {});
  // PC 앱: 다른 모니터가 있으면 청중 화면을 자동으로 띄웁니다.
  if (window.JeilDesktop?.openAudience) {
    const r = await window.JeilDesktop.openAudience({ windowed: false }).catch(() => null);
    if (r?.opened) setAud(true, r.external ? "청중 화면: 두 번째 모니터" : "청중 화면: 창");
  }
}

export function close() {
  if (!root) return;
  clearInterval(tick);
  try {
    bc.postMessage({ t: "end" });
  } catch {}
  bc?.close();
  bc = null;
  window.JeilDesktop?.closeAudience?.();
  try {
    audience && !audience.closed && audience.close();
  } catch {}
  audience = null;
  audienceAlive = false;
  root.remove();
  root = null;
  document.body.classList.remove("presenter");
  document.fullscreenElement && document.exitFullscreen().catch(() => {});
  ctx?.onClose?.();
  ctx = null;
}

// 편집 화면에서 슬라이드가 바뀌면(wl) 다시 그립니다.
export function sync() {
  root && render();
}

function slides() {
  return ctx.slides() || [];
}
function go(i) {
  const n = slides().length;
  i = Math.max(0, Math.min(n - 1, i));
  if (i !== ctx.index()) ctx.go(i);
  render();
}

function render() {
  if (!root) return;
  const list = slides(),
    i = ctx.index(),
    cur = list[i],
    nxt = list[i + 1];
  const fit = (s) => `<div class="pv-canvas" style="--ar:${s.aspect || 16 / 9}">${ctx.html(s)}</div>`;
  root.querySelector("#pvCurrent").innerHTML = cur ? fit(cur) : "";
  root.querySelector("#pvCurrent").classList.toggle("pv-dim", !!mode);
  root.querySelector("#pvNext").innerHTML = nxt ? fit(nxt) : `<div class="pv-endcard">마지막 ${ctx.unit || "슬라이드"}입니다</div>`;
  root.querySelector("#pvCount").textContent = `${i + 1} / ${list.length}`;
  const notes = (cur?.notes || "").trim();
  root.querySelector("#pvNotes").innerHTML = notes ? esc(notes).replace(/\n/g, "<br>") : '<span class="pv-empty">메모가 없습니다.</span>';
  root.querySelector("#pvNotes").scrollTop = 0;
  root.querySelector('[data-pv="black"]').classList.toggle("on", mode === "black");
  root.querySelector('[data-pv="white"]').classList.toggle("on", mode === "white");
  if (grid) renderGrid();
  broadcast();
}

function renderGrid() {
  const g = root.querySelector("#pvGrid");
  g.hidden = !grid;
  if (!grid) return;
  const i = ctx.index();
  g.innerHTML =
    `<div class="pv-grid-head"><b>모든 ${ctx.unit || "슬라이드"}</b><button class="pv-btn" data-pv="grid">닫기 (G)</button></div><div class="pv-grid-list">` +
    slides()
      .map((s, k) => `<button class="pv-grid-item ${k === i ? "active" : ""}" data-pv-go="${k}"><small>${k + 1}</small>${ctx.html(s, "grid")}</button>`)
      .join("") +
    "</div>";
  g.querySelector(".pv-grid-item.active")?.scrollIntoView({ block: "center" });
}

function broadcast() {
  if (!bc) return;
  const s = slides()[ctx.index()];
  try {
    bc.postMessage({ t: "show", html: s ? ctx.html(s) : "", aspect: s?.aspect || 16 / 9, bg: s?.background || "#fff", mode, title: ctx.title?.() || "" });
  } catch {}
}

function onAudience(m) {
  if (m.t === "hello") {
    setAud(true, audience ? "청중 화면: 창" : "청중 화면 연결됨");
    broadcast();
  } else if (m.t === "bye") setAud(false);
  else if (m.t === "key") handle(m.key);
}

function setAud(alive, label) {
  audienceAlive = alive;
  if (!root) return;
  root.querySelector("#pvAudState").textContent = alive ? label || "청중 화면 연결됨" : "청중 화면 없음";
  root.querySelector('[data-pv="audience"]').textContent = alive ? "청중 화면 닫기" : "청중 화면 열기";
}

async function toggleAudience() {
  if (audienceAlive) {
    window.JeilDesktop?.closeAudience?.();
    try {
      audience && !audience.closed && audience.close();
    } catch {}
    audience = null;
    setAud(false);
    return;
  }
  if (window.JeilDesktop?.openAudience) {
    const r = await window.JeilDesktop.openAudience({ windowed: true }).catch(() => null);
    if (r?.opened) setAud(true, r.external ? "청중 화면: 두 번째 모니터" : "청중 화면: 창");
    return;
  }
  audience = window.open("./audience.html", "jeil-audience", "popup,width=1280,height=760");
  if (!audience) ctx?.message?.("팝업이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요.");
}

function setNotesSize(px) {
  px = Math.max(12, Math.min(48, px));
  store.set("jeil-pv-notes", px);
  root?.style.setProperty("--pv-notes", px + "px");
}

function updateClock() {
  if (!root) return;
  root.querySelector("#pvElapsed").textContent = elapsed();
  const d = new Date();
  root.querySelector("#pvClock").textContent = d.toLocaleTimeString(window.JeilI18n?.locale || "ko-KR", { hour: "numeric", minute: "2-digit" });
}

function onClick(e) {
  const g = e.target.closest("[data-pv-go]");
  if (g) {
    grid = false;
    root.querySelector("#pvGrid").hidden = true;
    return go(Number(g.dataset.pvGo));
  }
  const b = e.target.closest("[data-pv]");
  if (!b) return;
  const a = b.dataset.pv;
  if (a === "audience") return toggleAudience();
  if (a === "pause") {
    if (paused) {
      started += Date.now() - pausedAt;
      paused = false;
      b.textContent = "❚❚";
    } else {
      pausedAt = Date.now();
      paused = true;
      b.textContent = "▶";
    }
    return updateClock();
  }
  if (a === "reset") {
    started = Date.now();
    pausedAt = started;
    return updateClock();
  }
  if (a === "font+") return setNotesSize(store.get("jeil-pv-notes", 22) + 2);
  if (a === "font-") return setNotesSize(store.get("jeil-pv-notes", 22) - 2);
  handle({ prev: "ArrowLeft", next: "ArrowRight", black: "b", white: "w", grid: "g", end: "Escape" }[a]);
}

// 키 처리(발표자 창과 청중 창 공통). 처리했으면 true.
function handle(key) {
  if (!root || !key) return false;
  const k = key.length === 1 ? key.toLowerCase() : key;
  const i = ctx.index();
  if (/^[0-9]$/.test(k)) {
    jump += k;
    clearTimeout(jumpTimer);
    jumpTimer = setTimeout(() => (jump = ""), 2500);
    root.querySelector("#pvCount").textContent = `${jump}번으로 이동… (Enter)`;
    return true;
  }
  if (k === "Enter" && jump) {
    const n = Number(jump);
    jump = "";
    go(n - 1);
    return true;
  }
  jump = "";
  if (k === "Escape") {
    if (grid) {
      grid = false;
      root.querySelector("#pvGrid").hidden = true;
      return true;
    }
    close();
    return true;
  }
  if (mode && ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(k)) {
    mode = null; // 검은/흰 화면 중에는 넘기기 전에 먼저 화면만 되돌립니다(파워포인트와 같음).
    render();
    return true;
  }
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"].includes(k)) return (go(i + 1), true);
  if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(k)) return (go(i - 1), true);
  if (k === "Home") return (go(0), true);
  if (k === "End") return (go(slides().length - 1), true);
  if (k === "b" || k === ".") return ((mode = mode === "black" ? null : "black"), render(), true);
  if (k === "w" || k === ",") return ((mode = mode === "white" ? null : "white"), render(), true);
  if (k === "g" || k === "-") {
    grid = !grid;
    renderGrid();
    return true;
  }
  return false;
}

export function onKey(e) {
  if (!root) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (handle(e.key)) {
    e.preventDefault();
    return true;
  }
  return false;
}
