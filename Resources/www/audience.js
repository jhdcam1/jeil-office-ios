// 청중 화면: 발표자 보기(presenter.js)가 보내는 슬라이드만 그립니다. 메모·시간은 보이지 않습니다.
const bc = new BroadcastChannel("jeil-present");
const stage = document.getElementById("stage"),
  wait = document.getElementById("wait");
bc.onmessage = (e) => {
  const m = e.data || {};
  if (m.t === "show") {
    wait.hidden = true;
    stage.hidden = false;
    document.body.style.setProperty("--ar", m.aspect || 16 / 9);
    stage.innerHTML = m.html || "";
    document.body.classList.toggle("black", m.mode === "black");
    document.body.classList.toggle("white", m.mode === "white");
    if (m.title) document.title = m.title + " - 청중 화면";
  } else if (m.t === "end") {
    window.close();
    stage.hidden = true;
    wait.hidden = false;
    wait.innerHTML = "발표가 끝났습니다.<br><small>이 창을 닫아도 됩니다.</small>";
  }
};
bc.postMessage({ t: "hello" });
addEventListener("pagehide", () => bc.postMessage({ t: "bye" }));
const fs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
document.getElementById("fs").onclick = fs;
addEventListener("dblclick", fs);
// 청중 창에서 누른 넘기기 키도 발표자 보기로 전달합니다(리모컨 포인터가 이 창에 있을 때).
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "f" || e.key === "F") return fs();
  if (e.key === "Escape" && document.fullscreenElement) return;
  e.preventDefault();
  bc.postMessage({ t: "key", key: e.key });
});
addEventListener("click", (e) => {
  if (e.target.id !== "fs") bc.postMessage({ t: "key", key: "ArrowRight" });
});
