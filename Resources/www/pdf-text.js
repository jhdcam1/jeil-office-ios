import {drawPdfStamps} from './stamp.js';
// Editable text objects remain separate from the legacy ink bitmap.
let active=null;
const histories=new WeakMap();
const clone=v=>structuredClone(v), limit=(v,a,b)=>Math.max(a,Math.min(b,v));
export function layoutText(ctx,item){
 const s=item.style||{},size=(s.size||18)*1.4,lineHeight=size*1.3;
 ctx.font=`${s.italic?'italic ':''}${s.bold?'bold ':''}${size}px "${s.font||'맑은 고딕'}"`;
 const width=Math.max(20,item.width||220),lines=[];
 for(const paragraph of String(item.text||'').split('\n')){let line='';for(const ch of Array.from(paragraph)){if(line&&ctx.measureText(line+ch).width>width){lines.push(line);line='';}line+=ch;}lines.push(line);}
 return{size,lineHeight,width,lines,height:Math.max(lineHeight,lines.length*lineHeight)};
}
export function drawTextAnnotations(ctx,record,page,width,height){
 const data=record.pdfTextAnnotations?.[page];if(!data)return;
 ctx.save();ctx.scale(width/data.width,height/data.height);
 for(const item of data.items){const s=item.style||{},l=layoutText(ctx,item);ctx.fillStyle=s.color||'#000000';ctx.textBaseline='alphabetic';ctx.textAlign=s.align==='center'?'center':s.align==='right'?'right':'left';
  const x=item.x+(ctx.textAlign==='center'?l.width/2:ctx.textAlign==='right'?l.width:0);
  l.lines.forEach((line,i)=>{const y=item.y+l.size+i*l.lineHeight;ctx.fillText(line,x,y);const w=ctx.measureText(line).width,left=x-(ctx.textAlign==='center'?w/2:ctx.textAlign==='right'?w:0);ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=Math.max(1,l.size/16);for(const shift of [s.underline?l.size*.12:null,s.strike?-l.size*.32:null].filter(v=>v!==null)){ctx.beginPath();ctx.moveTo(left,y+shift);ctx.lineTo(left+w,y+shift);ctx.stroke();}});
 }ctx.restore();
}
export async function compositeAnnotations(record,page,width,height){
 const data=record.pdfTextAnnotations?.[page];const c=document.createElement('canvas');c.width=width||data?.width||1;c.height=height||data?.height||1;
 const ctx=c.getContext('2d'),ink=record.annotations?.[page];if(ink){const img=new Image();img.src=ink;await img.decode();if(!width&&!data){c.width=img.naturalWidth||img.width;c.height=img.naturalHeight||img.height;}ctx.drawImage(img,0,0,c.width,c.height);}
 drawTextAnnotations(ctx,record,page,c.width,c.height);await drawPdfStamps(ctx,record,page,c.width,c.height);return c.toDataURL('image/png');
}
export function dispose(){active?.dispose();active=null;}
export function finish(){active?.finish();}
export function setMode(mode){active?.setMode(mode);}
export function setStyle(key,value){active?.style(key,value);}
export function command(name){active?.command(name);}
export function mount({record,page,canvas,onChanged,onSelection=()=>{},getStyle=()=>({}),mode='view'}){
 dispose();const container=canvas.parentElement,doc=canvas.ownerDocument;
 record.pdfTextAnnotations??={};const data=record.pdfTextAnnotations[page]??={width:canvas.width,height:canvas.height,items:[]};
 let history=histories.get(record);if(!history)histories.set(record,history={});const stack=history[page]??={undo:[],redo:[]};
 const layer=doc.createElement('div');layer.className='pdf-text-layer';layer.setAttribute('aria-label','PDF 글상자');container.append(layer);
 const measure=doc.createElement('canvas').getContext('2d');let selected=null,editing=null,beforeEdit=null,drag=null,points=new Set(),tap=null,blocked=false,scale=1,disposed=false;
 function snapshot(){return clone(data.items);}
 function checkpoint(before){if(JSON.stringify(before)===JSON.stringify(data.items))return;stack.undo.push(before);if(stack.undo.length>40)stack.undo.shift();stack.redo=[];updateButtons();}
 function updateButtons(){for(const [name,disabled] of [['undo',!stack.undo.length],['redo',!stack.redo.length],['delete',!selected],['duplicate',!selected]]){const b=doc.querySelector(`[data-pdf-text-action="${name}"]`);if(b)b.disabled=disabled;}}
 function changed(){onChanged();updateButtons();}
 function selectedItem(){return data.items.find(t=>t.id===selected);}
 function resize(){const w=container.getBoundingClientRect().width||canvas.width;scale=w/data.width;Object.assign(layer.style,{width:data.width+'px',height:data.height+'px',transform:`scale(${scale})`});}
 function point(e){const r=container.getBoundingClientRect();return{x:(e.clientX-r.left)/scale,y:(e.clientY-r.top)/scale};}
 function decorate(box,item){const l=layoutText(measure,item),s=item.style||{};Object.assign(box.style,{left:item.x+'px',top:item.y+'px',width:l.width+'px',minHeight:l.height+'px',fontFamily:`"${s.font||'맑은 고딕'}"`,fontSize:l.size+'px',lineHeight:l.lineHeight+'px',color:s.color||'#000',fontWeight:s.bold?'bold':'normal',fontStyle:s.italic?'italic':'normal',textAlign:s.align||'left',textDecoration:[s.underline?'underline':'',s.strike?'line-through':''].join(' ')});return l;}
 function finishEdit(){if(!editing)return;const item=selectedItem();if(item&&!item.text.trim()){data.items=data.items.filter(x=>x.id!==item.id);selected=null;}checkpoint(beforeEdit||snapshot());editing=null;beforeEdit=null;render();changed();}
 function render(){if(disposed)return;layer.replaceChildren();for(const item of data.items){const box=doc.createElement('div');box.className='pdf-text-object'+(selected===item.id?' selected':'');box.dataset.textId=item.id;box.tabIndex=mode==='view'?-1:0;box.setAttribute('aria-label',item.text||'빈 글상자');const l=decorate(box,item);const text=doc.createElement('div');text.className='pdf-text-display';text.textContent=l.lines.join('\n');box.append(text);
   if(selected===item.id&&mode!=='view'){const move=doc.createElement('button');move.type='button';move.className='pdf-text-move';move.textContent='✥ 이동';move.setAttribute('aria-label','글상자를 끌어서 이동');box.append(move);const grip=doc.createElement('button');grip.type='button';grip.className='pdf-text-resize';grip.setAttribute('aria-label','글상자 너비 조절');box.append(grip);}
   layer.append(box);
  }resize();updateButtons();}
 function select(id){selected=id;const s=selectedItem();if(s)onSelection(s.style||{});render();}
 function edit(id,isNew=false){if(editing===id){layer.querySelector('textarea')?.focus();return;}finishEdit();select(id);const item=selectedItem();if(!item)return;beforeEdit=isNew?data.items.filter(x=>x.id!==id).map(clone):snapshot();editing=id;
  const box=layer.querySelector(`[data-text-id="${id}"]`),display=box.querySelector('.pdf-text-display'),area=doc.createElement('textarea');area.className='pdf-text-input';area.setAttribute('aria-label','PDF 글상자 내용');area.value=item.text;area.spellcheck=false;display.hidden=true;box.append(area);
  const size=()=>{const l=decorate(box,item);area.style.height=Math.max(l.height,area.scrollHeight/1||0)+'px';};
  area.addEventListener('input',()=>{item.text=area.value;size();changed();});area.addEventListener('blur',e=>{if(e.relatedTarget?.closest('#toolbar'))return;queueMicrotask(()=>{if(!disposed&&editing===id&&doc.activeElement!==area&&!doc.activeElement?.closest('#toolbar'))finishEdit();});});
  area.addEventListener('keydown',e=>{e.stopPropagation();if(e.isComposing)return;if(e.key==='Escape'||(e.key==='Enter'&&(e.ctrlKey||e.metaKey))){e.preventDefault();finishEdit();layer.querySelector(`[data-text-id="${id}"]`)?.focus();}});
  size();area.focus();area.setSelectionRange(area.value.length,area.value.length);
 }
 function cancelDrag(){if(drag){Object.assign(drag.item,drag.original);drag=null;render();}tap=null;}
 function down(e){if(mode==='view'||!['text','select'].includes(mode)||e.button>0)return;points.add(e.pointerId);if(points.size>1||e.isPrimary===false){blocked=true;cancelDrag();return;}if(blocked||e.target.closest('textarea'))return;
  const box=e.target.closest('[data-text-id]');if(box){const id=box.dataset.textId;const handle=e.target.closest('.pdf-text-move,.pdf-text-resize');if(handle){finishEdit();select(id);const item=selectedItem();drag={id:e.pointerId,item,original:clone(item),before:snapshot(),start:point(e),resize:handle.classList.contains('pdf-text-resize')};layer.setPointerCapture?.(e.pointerId);e.preventDefault();return;}tap={id:e.pointerId,item:id,x:e.clientX,y:e.clientY};}
  else{finishEdit();tap={id:e.pointerId,x:e.clientX,y:e.clientY,point:point(e)};}
 }
 function move(e){if(blocked||points.size!==1)return;if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>7)tap=null;if(!drag||drag.id!==e.pointerId)return;const p=point(e),dx=p.x-drag.start.x,dy=p.y-drag.start.y,item=drag.item;
  if(drag.resize)item.width=limit(drag.original.width+dx,30,data.width-item.x);else{const h=layoutText(measure,item).height;item.x=limit(drag.original.x+dx,0,Math.max(0,data.width-item.width));item.y=limit(drag.original.y+dy,0,Math.max(0,data.height-h));}render();e.preventDefault();
 }
 function up(e){if(!blocked&&points.size===1){if(drag?.id===e.pointerId){checkpoint(drag.before);drag=null;changed();}else if(tap?.id===e.pointerId&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=7){if(tap.item){if(mode==='text')edit(tap.item);else{finishEdit();select(tap.item);layer.querySelector(`[data-text-id="${tap.item}"]`)?.focus();}}else if(mode==='text'){const p=tap.point;const item={id:'t'+Date.now().toString(36)+Math.random().toString(36).slice(2,8),x:limit(p.x,0,data.width-35),y:limit(p.y,0,data.height-30),width:Math.min(240,Math.max(35,data.width-p.x)),text:'',style:clone(getStyle())};data.items.push(item);edit(item.id,true);}else{selected=null;render();}}}points.delete(e.pointerId);tap=null;if(!points.size)blocked=false;}
 function cancel(e){cancelDrag();points.delete(e.pointerId);blocked=points.size>0;}
 const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel};for(const [name,fn]of Object.entries(events))layer.addEventListener(name,fn);
 layer.addEventListener('dblclick',e=>{const id=e.target.closest('[data-text-id]')?.dataset.textId;if(id&&mode!=='view')edit(id);});
 layer.addEventListener('keydown',e=>{if(e.target.closest('textarea')||mode==='view')return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();api.command(e.key.toLowerCase()==='y'||e.shiftKey?'redo':'undo');return;}if(!selected)return;if(e.key==='Enter'){e.preventDefault();edit(selected);}else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();api.command('delete');}else if(e.key.startsWith('Arrow')){e.preventDefault();const item=selectedItem(),before=snapshot(),step=e.shiftKey?10:1;item.x=limit(item.x+({ArrowLeft:-step,ArrowRight:step}[e.key]||0),0,Math.max(0,data.width-item.width));item.y=limit(item.y+({ArrowUp:-step,ArrowDown:step}[e.key]||0),0,Math.max(0,data.height-layoutText(measure,item).height));checkpoint(before);render();layer.querySelector(`[data-text-id="${selected}"]`)?.focus();changed();}});
 const observer=new ResizeObserver(resize);observer.observe(container);
 const api={finish:finishEdit,setMode(next){cancelDrag();points.clear();blocked=false;finishEdit();mode=next;layer.style.pointerEvents=['text','select'].includes(mode)?'auto':'none';layer.style.cursor=mode==='text'?'text':'default';if(mode==='view')selected=null;render();},style(key,value){const item=selectedItem();if(!item)return;const before=snapshot();item.style??={};item.style[key]=value;if(editing){const box=layer.querySelector(`[data-text-id="${selected}"]`),area=box.querySelector('textarea'),l=decorate(box,item);area.style.height='1px';area.style.height=Math.max(l.height,area.scrollHeight||0)+'px';area.focus();}else{checkpoint(before);render();}changed();},command(name){finishEdit();const before=snapshot(),item=selectedItem();if(name==='undo'||name==='redo'){const from=stack[name],to=stack[name==='undo'?'redo':'undo'];if(!from.length)return;to.push(snapshot());data.items=from.pop();selected=null;}else if(name==='delete'&&item){data.items=data.items.filter(x=>x.id!==selected);selected=null;checkpoint(before);}else if(name==='duplicate'&&item){const copy=clone(item);copy.id+='c'+Date.now().toString(36);copy.x=limit(copy.x+20,0,data.width-copy.width);copy.y=limit(copy.y+20,0,data.height-layoutText(measure,copy).height);data.items.push(copy);selected=copy.id;checkpoint(before);}else if(name==='clear'){data.items=[];selected=null;checkpoint(before);}render();changed();},dispose(){finishEdit();disposed=true;observer.disconnect();for(const [name,fn]of Object.entries(events))layer.removeEventListener(name,fn);layer.remove();}};
 active=api;api.setMode(mode);return api;
}
