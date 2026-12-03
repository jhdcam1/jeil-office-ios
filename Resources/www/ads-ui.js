// JEIL 오피스 — 오른쪽 아래 광고 카드, 프로그램 정보 창 (광고로 운영하는 무료 프로그램)
// 광고는 PC 프로그램(window.JeilAds)에서만 나옵니다. 웹·안드로이드에서는 아무것도 하지 않습니다.
import {toast} from './pc-ui.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const ads = () => window.JeilAds;
export const HOMEPAGE = 'https://www.jmv.kr';
export const EMAIL = 'support@jmv1.app';

function layer(className, html) {
  const d = document.createElement('dialog');
  d.className = 'jeil-layer ' + className;
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
  return d;
}
const openUrl = url => ads()?.open ? ads().open(url) : window.open(url, '_blank', 'noopener');

// ------------------------------------------------------------------ 광고 카드
let card = null, busyTimer = null;
const busy = () => !!(document.querySelector('dialog[open]') || document.fullscreenElement || document.querySelector('.present-layer, .presenting'));

// 발표 중(발표 보기·발표자 보기)에는 광고를 띄우지 않고, 발표가 끝난 뒤 보여 줍니다(종료 광고는 그대로).
const presenting = () => document.body.classList.contains('presentation') || document.body.classList.contains('presenter') || !!document.getElementById('pdfShow');
async function show(placement) {
  if (placement !== 'exit' && presenting()) {
    const wait = setInterval(() => { if (!presenting()) { clearInterval(wait); show(placement); } }, 5000);
    return;
  }
  if (!ads() || card) { if (placement === 'exit' && !card) ads()?.exitDone(); return; }
  const exit = placement === 'exit';
  // 대화상자를 쓰는 중이거나 발표 중이면 끝날 때까지 미룹니다(종료 광고는 바로).
  if (!exit && busy()) { clearTimeout(busyTimer); busyTimer = setTimeout(() => show(placement), 20000); return; }
  let r;
  try { r = await ads().fetch(placement); } catch { r = null; }
  if (!r?.enabled || !r.ad) { if (exit) ads().exitDone(); return; }
  const ad = r.ad;
  let left = Math.max(0, ad.wait ?? 5), timer = null, closed = false;
  card = document.createElement('aside');
  card.className = 'ad-card' + (exit ? ' exit' : '');
  card.setAttribute('role', 'complementary');
  card.setAttribute('aria-label', '광고');
  card.innerHTML = `<div class="ad-head"><span class="ad-tag">${exit ? '광고 · 이용해 주셔서 감사합니다' : '광고'}</span><button type="button" class="ad-close" disabled></button></div>
    <button type="button" class="ad-pic" ${ad.link ? '' : 'disabled'} title="${esc(ad.alt)}"><img alt="${esc(ad.alt)}" src="${esc(ad.image)}"></button>
    ${ad.link ? '<button type="button" class="ad-more">자세히 보기 →</button>' : ''}`;
  document.body.append(card);
  requestAnimationFrame(() => card?.classList.add('show'));
  const closeBtn = card.querySelector('.ad-close');
  const finish = () => {
    if (closed) return; closed = true;
    clearInterval(timer);
    const el = card; card = null;
    el.classList.remove('show');
    setTimeout(() => el.remove(), 250);
    if (exit) ads().exitDone();
  };
  const refresh = () => {
    const can = left <= 0;
    closeBtn.disabled = !can;
    closeBtn.textContent = !can ? `${left}초 후 닫기` : exit ? '종료' : '닫기 ✕';
  };
  timer = setInterval(() => {
    left--;
    if (exit && left <= -6) return finish(); // 종료 광고는 닫기가 풀리고 6초 뒤 스스로 닫힙니다
    refresh();
  }, 1000);
  refresh();
  closeBtn.onclick = () => { if (left <= 0) finish(); };
  const go = () => ad.link && openUrl(ad.link);
  card.querySelector('.ad-pic').onclick = go;
  card.querySelector('.ad-more')?.addEventListener('click', go);
}

export function init() {
  ads()?.onShow?.(placement => show(placement));
}

// ------------------------------------------------------------------ 프로그램 정보
export function about(version) {
  const pc = !!ads();
  const d = layer('confirm-dialog about-dialog', `<div class="about-head"><img src="./icon.svg" alt="" width="56" height="56"><div><h2>JEIL 오피스</h2><p class="about-ver">버전 ${esc(version || '')}</p></div></div>
    <p>한글(HWP)·워드·엑셀·PDF·프레젠테이션 문서를 열고 고치는 문서 편집기입니다. 문서는 ${pc ? '이 PC' : '이 기기'} 안에서만 처리하며 서버로 보내지 않습니다.</p>
    ${pc ? `<div class="about-notice"><strong>광고 안내</strong><p>무료로 제공하기 위해 프로그램을 시작할 때, 사용 중 30분마다, 끝낼 때 한 번씩 오른쪽 아래에 광고가 나옵니다(몇 초 뒤 닫을 수 있음). 광고는 제일영상비전의 서비스·제휴 광고이며, 광고 덕분에 모든 기능을 무료로 쓸 수 있습니다. 광고를 받을 때 이름·이메일 같은 개인정보는 보내지 않습니다.</p></div>` : ''}
    <dl class="about-contact"><dt>만든 곳</dt><dd>제일영상비전</dd><dt>홈페이지</dt><dd><a href="#" data-url="${HOMEPAGE}">www.jmv.kr</a></dd><dt>이메일</dt><dd><a href="#" data-url="mailto:${EMAIL}">${EMAIL}</a></dd></dl>
    <p class="about-legal" data-i18n-skip>본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.<br>한글·HWP는 (주)한글과컴퓨터, Word·Excel·PowerPoint는 Microsoft Corporation, PDF는 Adobe Inc.의 상표이며, JEIL 오피스는 이 회사들과 관계없는 독립 프로그램입니다.<br><span lang="en">Hangul/HWP are trademarks of Hancom Inc.; Word, Excel and PowerPoint of Microsoft Corporation; PDF of Adobe Inc. JEIL Office is an independent product not affiliated with these companies.</span></p>
    <div class="dialog-actions"><button class="primary" data-act="close">닫기</button></div>`);
  d.querySelectorAll('[data-url]').forEach(a => a.onclick = e => {
    e.preventDefault();
    const u = a.dataset.url;
    if (u.startsWith('mailto:')) { navigator.clipboard?.writeText(EMAIL).catch(() => {}); toast(`이메일 주소를 복사했습니다: ${EMAIL}`); }
    else openUrl(u);
  });
  d.querySelector('[data-act="close"]').onclick = () => d.close();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
}
