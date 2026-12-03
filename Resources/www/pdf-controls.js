import * as Text from './pdf-text.js';
import {panel} from './format-tools.js';
let textStyle={font:'맑은 고딕',size:18};
// JEIL Office PDF controls v1.0.1: viewing never writes to the annotation canvas.
const controllers = new WeakMap();
let view = null;

export function attachDrawing({canvas, getMode, getColor, getText, onChanged, onMessage}) {
  controllers.get(canvas)?.dispose();
  const ctx = canvas.getContext('2d');
  const pointers = new Set();
  let gesture = null, blocked = false;
  const point = e => {
    const rect = canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.left)*canvas.width/rect.width, y:(e.clientY-rect.top)*canvas.height/rect.height};
  };
  const release = id => { try { if(canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id); } catch {} };
  const rollback = () => {
    if (gesture?.backup && gesture.painted) ctx.putImageData(gesture.backup,0,0);
    gesture = null;
  };
  const down = e => {
    if (getMode()==='view' || !canvas.dataset.ready || e.button>0) return;
    pointers.add(e.pointerId);
    if (pointers.size>1 || e.isPrimary===false) { blocked=true; rollback(); return; }
    if (blocked) return;
    const mode=getMode();
    if (!['pen','highlight'].includes(mode)) return;
    const p=point(e);
    gesture={id:e.pointerId,mode,first:p,last:p,startX:e.clientX,startY:e.clientY,painted:false,moved:false,
      backup:ctx.getImageData(0,0,canvas.width,canvas.height)};
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  };
  const move = e => {
    if (getMode()==='view') {rollback();return;}
    if (blocked || pointers.size!==1 || !gesture || e.pointerId!==gesture.id) return;
    const p=point(e);
    if (Math.hypot(e.clientX-gesture.startX,e.clientY-gesture.startY)>8) gesture.moved=true;
    ctx.beginPath();ctx.moveTo(gesture.last.x,gesture.last.y);ctx.lineTo(p.x,p.y);
    ctx.strokeStyle=gesture.mode==='highlight'?'rgba(255,220,30,0.12)':getColor();
    ctx.lineWidth=gesture.mode==='highlight'?28:3;ctx.lineCap='round';ctx.stroke();
    gesture.painted=true;gesture.last=p;
  };
  const up = e => {
    const g=gesture;
    if (!blocked && pointers.size===1 && g?.id===e.pointerId && getMode()!=='view') {
      if(g.painted) {canvas.dataset.annotated='1';onChanged();}
      gesture=null;
    }
    pointers.delete(e.pointerId);release(e.pointerId);
    if(!pointers.size) blocked=false;
  };
  const cancel = e => {
    rollback();pointers.delete(e.pointerId);release(e.pointerId);blocked=pointers.size>0;
  };
  const listeners={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:e=>{if(gesture?.id===e.pointerId)cancel(e);}};
  for(const [name,fn] of Object.entries(listeners))canvas.addEventListener(name,fn);
  const controller={
    cancel(){rollback();for(const id of pointers)release(id);pointers.clear();blocked=false;},
    dispose(){for(const [name,fn] of Object.entries(listeners))canvas.removeEventListener(name,fn);pointers.clear();gesture=null;}
  };
  controllers.set(canvas,controller);
  return controller;
}

export function setMode(mode, doc=document) {
  const canvas=doc.querySelector('#pdfOverlay');
  if(!canvas)return;
  controllers.get(canvas)?.cancel();
  const reading=mode==='view';Text.setMode(mode);
  canvas.style.pointerEvents=['pen','highlight'].includes(mode)?'auto':'none';
  canvas.style.touchAction=reading?'auto':'pinch-zoom';
  canvas.style.cursor=reading?'default':'crosshair';
  canvas.setAttribute('aria-hidden',reading?'true':'false');
  const stage=doc.querySelector('#pdfContainer')?.parentElement;
  if(stage)stage.style.touchAction='pan-x pan-y pinch-zoom';
  for(const button of doc.querySelectorAll('[data-pdf-tool]')) {
    const selected=button.dataset.pdfTool===mode;
    button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));
  }
  const memo=doc.querySelector('#pdfText'),color=doc.querySelector('#penColor');
  if(memo)memo.hidden=true;const formats=doc.querySelector('#pdfTextFormats');if(formats)formats.hidden=!['text','select'].includes(mode);for(const b of doc.querySelectorAll('[data-pdf-text-action]'))b.hidden=!['text','select'].includes(mode);
  if(color)color.hidden=!["pen","highlight"].includes(mode);
  const note=doc.querySelector('.notice');
  if(note)note.textContent=['text','select'].includes(mode)?'T 텍스트 입력: 문서를 눌러 바로 쓰세요. 글상자 위의 ✥ 이동 손잡이를 끌어 위치를 옮기세요. 두 번 눌러 재입력 · Delete: 삭제 · Esc: 입력 완료':reading?'보기·확대 모드 · 손가락으로 확대하거나 이동해도 주석이 그려지지 않습니다.':'주석 모드 · 한 손가락으로 작성합니다. 두 손가락 확대를 시작하면 진행 중인 주석은 취소됩니다.';
}

export function syncZoom() {
  if(!view)return;
  const doc=view.doc,box=doc.querySelector('#pdfContainer'),canvas=doc.querySelector('#pdfCanvas');
  if(!box||!canvas)return;
  const stage=box.parentElement,styles=doc.defaultView.getComputedStyle(stage);
  const available=Math.max(100,stage.clientWidth-(parseFloat(styles.paddingLeft)||0)-(parseFloat(styles.paddingRight)||0));
  const fit=Math.min(canvas.width/1.4,available);
  const pages=doc.querySelector('#pdfPages');if(pages){pages.style.setProperty('--pdf-w',Math.round(fit*view.zoom)+'px');pages.classList.toggle('wide',view.zoom>1);}
  box.style.maxWidth='none';box.style.width=Math.round(fit*view.zoom)+'px';box.style.marginLeft=view.zoom>1?'0':'auto';box.style.marginRight=view.zoom>1?'0':'auto';
  const label=doc.querySelector('#pdfZoomLabel');if(label)label.textContent=Math.round(view.zoom*100)+'%';
}
export function setupView(doc=document) {
  if(view?.resize)view.doc.defaultView.removeEventListener('resize',view.resize);
  view={doc,zoom:1};view.resize=()=>syncZoom();doc.defaultView.addEventListener('resize',view.resize);
  for(const button of doc.querySelectorAll('[data-pdf-zoom]'))button.addEventListener('click',()=>{
    const action=button.dataset.pdfZoom;
    view.zoom=action==='fit'?1:Math.max(0.5,Math.min(4,Math.round((view.zoom+(action==='in'?0.25:-0.25))*100)/100));
    syncZoom();
  });
  const toolbar=doc.querySelector('#toolbar');if(toolbar&&!doc.querySelector('#pdfTextFormats')){const controls=view.formats=panel({container:toolbar,prefix:'pdf',onFontAdded(name){textStyle.font=name;Text.setStyle('font',name);},onChange(k,v){textStyle[k]=v;Text.setStyle(k,v);if(k==='color')doc.querySelector('#penColor').value=v;},onMessage:msg=>{const n=doc.querySelector('.notice');if(n)n.textContent=msg;}});controls.box.id='pdfTextFormats';controls.sync(textStyle);}
  for(const b of doc.querySelectorAll('[data-pdf-text-action]'))b.onclick=()=>{const action=b.dataset.pdfTextAction;if(action==='undo'||action==='redo')doc.querySelector(action==='undo'?'#editUndo':'#editRedo')?.click();else Text.command(action);};
  setMode('view',doc);
}

export function mountText(options){return Text.mount({...options,getStyle:()=>textStyle,onSelection:s=>{textStyle={...s};view?.formats?.sync(textStyle);}});}
