// PPTX 안에 함께 저장된 글꼴(포함 글꼴)을 꺼내 이 화면에 등록합니다.
// 구글 슬라이드·파워포인트는 글꼴을 EOT(MicroType Express 압축) 형태로 ppt/fonts/*.fntdata 에 넣습니다.
// 등록하면 이 PC에 그 글꼴이 없어도 원본과 같은 모양으로 보입니다(파일 밖으로 꺼내 설치하지는 않음).
let mtxLib = null;
const faces = new Map(); // "글꼴|굵기|기울임" → FontFace
const hangul = new Set();
const SLOTS = { regular: ['400', 'normal'], bold: ['700', 'normal'], italic: ['400', 'italic'], boldItalic: ['700', 'italic'] };
const MAX = 30 * 1024 * 1024;
const KOREAN = /KR|Korean|CJK|Gothic|Myeongjo|Nanum|Malgun|Pretendard|Spoqa|Gulim|Dotum|Batang|Gungsuh|고딕|명조|나눔|맑은|굴림|돋움|바탕|궁서|본고딕|본명조/i;

async function lib() {
  return (mtxLib ??= import('./vendor/mtx-decompressor.mjs'));
}
function isSfnt(b) {
  const t = String.fromCharCode(b[0], b[1], b[2], b[3]);
  return t === '\0\x01\0\0' || t === 'OTTO' || t === 'true';
}
function isEot(b) {
  if (b.length < 36) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return v.getUint32(0, true) === b.length && [0x00010000, 0x00020001, 0x00020002].includes(v.getUint32(8, true));
}
function resolve(target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = ['ppt'];
  for (const s of target.split('/')) s === '..' ? parts.pop() : s && s !== '.' && parts.push(s);
  return parts.join('/');
}
function updateFallback() {
  // 원본 글꼴에 한글이 없으면(예: Montserrat) 파일에 같이 들어 있는 한글 글꼴로 이어서 그립니다.
  const list = [...hangul].map((n) => `"${n.replace(/["\\]/g, '')}"`).join(', ');
  document.documentElement.style.setProperty('--pptx-fallback', list ? list + ', "Malgun Gothic"' : '"Malgun Gothic"');
}

// zip: JSZip 객체. 돌려주는 값: 등록한 글꼴 이름 목록.
export async function registerEmbedded(zip) {
  const out = new Set();
  try {
    const presFile = zip.file('ppt/presentation.xml'),
      relFile = zip.file('ppt/_rels/presentation.xml.rels');
    if (!presFile || !relFile) return [];
    const pres = new DOMParser().parseFromString(await presFile.async('string'), 'application/xml'),
      list = [...pres.getElementsByTagNameNS('*', 'embeddedFont')];
    if (!list.length) return [];
    const rels = new DOMParser().parseFromString(await relFile.async('string'), 'application/xml'),
      target = new Map([...rels.getElementsByTagNameNS('*', 'Relationship')].map((r) => [r.getAttribute('Id'), r.getAttribute('Target') || '']));
    for (const ef of list) {
      const name = [...ef.children].find((c) => c.localName === 'font')?.getAttribute('typeface');
      if (!name) continue;
      for (const slot of [...ef.children]) {
        const style = SLOTS[slot.localName];
        if (!style) continue;
        const key = `${name}|${style[0]}|${style[1]}`;
        if (faces.has(key)) {
          out.add(name);
          continue;
        }
        const rid = [...slot.attributes].find((a) => a.localName === 'id')?.value,
          file = rid && zip.file(resolve(target.get(rid) || ''));
        if (!file) continue;
        try {
          let bytes = new Uint8Array(await file.async('arraybuffer'));
          if (bytes.length > MAX) continue;
          if (isEot(bytes)) bytes = (await lib()).eotToTtf(bytes);
          else if (!isSfnt(bytes)) continue;
          const face = new FontFace(name, bytes, { weight: style[0], style: style[1] });
          await face.load();
          document.fonts.add(face);
          faces.set(key, face);
          out.add(name);
          if (KOREAN.test(name)) hangul.add(name);
        } catch (e) {
          console.warn('embedded font', name, slot.localName, e?.message || e);
        }
      }
    }
  } catch (e) {
    console.warn('embedded fonts', e?.message || e);
  }
  updateFallback();
  return [...out];
}

// 글꼴 이름 → 화면에 쓸 font-family 값(없는 글꼴은 포함 한글 글꼴 → 맑은 고딕 순으로 대신 그림)
export function family(name) {
  const n = String(name || '').replace(/["\;<>]/g, '');
  return `${n && !n.startsWith('+') ? `"${n}", ` : ''}var(--pptx-fallback, "Malgun Gothic"), "맑은 고딕", "Apple SD Gothic Neo", sans-serif`;
}
export function has(name) {
  return [...faces.keys()].some((k) => k.startsWith(name + '|'));
}
