import {mountLayer} from './stamp.js';
import * as Fonts from './font-manager.js';
import {panel} from './format-tools.js';
import {createPanZoom} from './panzoom.js';
let enginePromise,active,generation=0;
export async function engine(){
 if(!enginePromise)enginePromise=(async()=>{
  await Fonts.initialize();let ctx;
  globalThis.measureTextWidth=(font,text)=>{ctx??=document.createElement('canvas').getContext('2d');ctx.font=font;return ctx.measureText(text).width;};
  const lib=await import('./vendor/rhwp/rhwp.js');
  const response=await fetch(new URL('./vendor/rhwp/rhwp_bg.wasm',import.meta.url));
  if(!response.ok)throw Error('HWP 엔진을 불러올 수 없습니다. 앱을 다시 실행해 주세요.');
  await lib.default({module_or_path:await response.arrayBuffer()});return lib;
 })().catch(e=>{enginePromise=null;throw e;});
 return enginePromise;
}
export function status(){return active?`${active.page+1} / ${active.doc.pageCount()} 페이지 · HWP 글 수정`:'HWP 불러오는 중';}
export function dispose(){active?.flush?.();active?.cleanup?.();generation++;active?.pan?.destroy();active?.resize?.disconnect();if(active?.url)URL.revokeObjectURL(active.url);active?.doc?.free();active=null;}
export function textDiff(before,after){const a=Array.from(before),b=Array.from(after);let start=0,end=0;while(start<a.length&&start<b.length&&a[start]===b[start])start++;while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;return{start,count:a.length-start-end,text:b.slice(start,b.length-end).join('')};}
function result(raw){const r=JSON.parse(raw);if(r.ok===false)throw Error(r.error||r.message||'글을 수정할 수 없습니다.');return r;}
export function paragraphText(doc,target){const {sectionIndex:s,paragraphIndex:p,parentParaIndex:parent,cellPath:path}=target;
 return path?.length?doc.getTextInCellByPath(s,parent,JSON.stringify(path),0,doc.getCellParagraphLengthByPath(s,parent,JSON.stringify(path))):doc.getTextRange(s,p,0,doc.getParagraphLength(s,p));
}
export function replaceParagraph(doc,target,before,after){const d=textDiff(before,after);if(!d.count&&!d.text)return false;
 const s=target.sectionIndex,p=target.paragraphIndex;
 if(target.cellPath?.length){const path=JSON.stringify(target.cellPath);if(d.count)result(doc.deleteTextInCellByPath(s,target.parentParaIndex,path,d.start,d.count));if(d.text)result(doc.insertTextInCellByPath(s,target.parentParaIndex,path,d.start,d.text));}
 else result(doc.replaceText(s,p,d.start,d.count,d.text));
 return true;
}
export function checkedBytes(doc,format,HwpDocument){
 const exported=format==='hwpx'?doc.exportHwpxWithReport():doc.exportHwpWithReport();
 let bytes;
 try{const report=JSON.parse(exported.contentLoss());if(report.count||report.losses?.length)throw Error('이 문서에는 저장 시 보존할 수 없는 요소가 있습니다. 원본은 그대로 유지됩니다. 한컴에서 편집해 주세요.');bytes=exported.takeBytes();}finally{exported.free();}
 const check=new HwpDocument(bytes);
 try{if(check.getTextFileText()!==doc.getTextFileText())throw Error('저장 검증에서 본문 차이가 발견되어 수정을 적용하지 않았습니다.');}finally{check.free();}
 return bytes;
}
const mime=f=>f==='hwpx'?'application/hwp+zip':'application/x-hwp';
export async function exportFile(format,record){
 if(!active||active.record!==record)throw Error('문서를 먼저 정상적으로 열어 주세요.');
 if(!flush())throw Error('저장되지 않은 입력을 먼저 확인해 주세요.');
 if(format==='txt'){let text=active.doc.getTextFileText();try{text=JSON.parse(text);}catch{}return new Blob([text],{type:'text/plain;charset=utf-8'});}
 if(format===record.ext)return record.hwpEdited||record.original;
 const {HwpDocument}=await engine();return new Blob([checkedBytes(active.doc,format,HwpDocument)],{type:mime(format)});
}
export async function mount({record,onChanged,onMessage,doc:ui=document}){
 dispose();const token=generation,$=s=>ui.querySelector(s);
 $('#toolbar').innerHTML='';$('#editorBody').innerHTML='<div class="workspace"><p>한글 문서를 불러오는 중…</p></div>';
 let documentModel;
 try{
  const {HwpDocument}=await engine();if(token!==generation)return;
  documentModel=new HwpDocument(new Uint8Array(await(record.hwpEdited||record.original).arrayBuffer()));
  if(token!==generation){documentModel.free();return;}
  const state=active={doc:documentModel,record,page:0,mode:'view',url:null,undo:[],redo:[],pan:null,edit:null,target:null};
  const btn=(id,text)=>`<button class="tool" id="${id}">${text}</button>`;
  $('#toolbar').innerHTML=btn('hwpPrev','◀')+'<span id="hwpPage" class="zoom-label"></span>'+btn('hwpNext','▶')+btn('hwpView','보기 / 확대')+btn('hwpEdit','T 바로 편집')+btn('hwpMinus','−')+'<span id="hwpScale" class="zoom-label"></span>'+btn('hwpPlus','+')+btn('hwpFit','가로 맞춤')+btn('hwpAll','전체 맞춤')+btn('hwpUndo','↶ 취소')+btn('hwpRedo','↷ 다시')+btn('hwpDone','입력 완료');
  const tablebar=ui.createElement('div');tablebar.className='hwp-table-tools';tablebar.innerHTML='<span id="hwpCellLabel">표 셀을 선택하세요</span><select id="hwpTableAction" aria-label="표 편집"><option value="">표 편집…</option><option value="rowAbove">위에 행 추가</option><option value="rowBelow">아래에 행 추가</option><option value="colLeft">왼쪽에 열 추가</option><option value="colRight">오른쪽에 열 추가</option><option value="deleteRow">현재 행 삭제</option><option value="deleteCol">현재 열 삭제</option><option value="mergeRight">오른쪽 셀과 합치기</option><option value="mergeDown">아래 셀과 합치기</option><option value="split">합친 셀 나누기</option></select>';
  $('#toolbar').append(tablebar);
  const formatting=panel({container:$('#toolbar'),prefix:'hwp',onChange:applyFormat,onFontAdded:()=>render(),onMessage});formatting.box.classList.add('hwp-inline-formats');
  $('#editorBody').innerHTML='<div class="workspace hwp-area document-viewport"><div class="document-spacer"><div class="document-scaled"><img id="hwpPageImage" draggable="false" alt="한글 문서 페이지"></div></div></div>';
  const viewport=$('.hwp-area'),content=$('.document-scaled'),spacer=$('.document-spacer'),img=$('#hwpPageImage');content.style.position='relative';
  const pan=state.pan=createPanZoom({viewport,content,spacer,onScale:s=>$('#hwpScale').textContent=`${Math.round(s*100)}%`});
  function info(){const n=documentModel.pageCount();state.page=Math.max(0,Math.min(state.page,n-1));$('#hwpPage').textContent=`${state.page+1} / ${n}`;$('#hwpPrev').disabled=state.page===0;$('#hwpNext').disabled=state.page>=n-1;$('#hwpUndo').disabled=!state.undo.length;$('#hwpRedo').disabled=!state.redo.length;$('#docStatus').textContent=status();ui.dispatchEvent(new ui.defaultView.Event('jeil-history-change'));}
  function render(fit=false){info();const page=JSON.parse(documentModel.getPageInfo(state.page));if(state.url)URL.revokeObjectURL(state.url);
   state.url=URL.createObjectURL(new Blob([Fonts.embedSvgFonts(documentModel.renderPageSvg(state.page))],{type:'image/svg+xml'}));img.src=state.url;img.style.width=`${page.width}px`;img.style.height=`${page.height}px`;content.style.width=`${page.width}px`;pan.size(page.width,page.height);if(fit)pan.fit();if(state.edit)positionEditor();stampHandles();
  }
  /* v1.2: 이 앱에서 찍은 도장은 손잡이로 옮기기·크기 조절·삭제할 수 있습니다(한글 문서 안의 그림 위치를 직접 바꿈). */
  function findStamp(st){try{if(JSON.parse(documentModel.getPictureProperties(st.s,st.p,st.c)).description===st.id)return true;}catch{}
   for(let c=0;c<64;c++){try{if(JSON.parse(documentModel.getPictureProperties(st.s,st.p,c)).description===st.id){st.c=c;return true;}}catch{}}return false;}
  function stampHandles(){const list=(record.hwpStamps||[]).filter(findStamp);record.hwpStamps=list;const shown=[],boxes=[];
   for(const st of list){try{const pr=JSON.parse(documentModel.getPictureProperties(st.s,st.p,st.c));
     /* 그림 위치: 쪽 기준(Paper)으로 놓인 도장은 위치 값으로 상자를 계산합니다(1px=75 HWPUNIT). */
     if(pr.treatAsChar||pr.horzRelTo!=='Paper'||pr.vertRelTo!=='Paper')continue;const pg=JSON.parse(documentModel.getCursorRect(st.s,st.p,0)).pageIndex;
     if(pg===state.page){shown.push(st);boxes.push({left:pr.horzOffset/75,top:pr.vertOffset/75,width:pr.width/75,height:pr.height/75,src:st.src});}}catch{}}
   if(!boxes.length){content.querySelector(':scope > .stamp-layer')?.remove();return;}
   const HU=7200/96,orig=boxes.map(b=>({...b}));/* 손잡이가 boxes를 직접 고치므로 처음 위치를 따로 둡니다 */
   mountLayer({host:content,items:boxes,onCommit(i,r){const st=shown[i],b=orig[i],snap=documentModel.saveSnapshot();try{const pr=JSON.parse(documentModel.getPictureProperties(st.s,st.p,st.c));
      const res=JSON.parse(documentModel.setPictureProperties(st.s,st.p,st.c,JSON.stringify({horzOffset:Math.max(0,Math.round(pr.horzOffset+(r.left-b.left)*HU)),vertOffset:Math.max(0,Math.round(pr.vertOffset+(r.top-b.top)*HU)),width:Math.round(r.width*HU),height:Math.round(r.height*HU)})));
      if(res.ok===false)throw Error(res.error);saveModel();pushUndo(snap);render();}catch(e){documentModel.restoreSnapshot(snap);fail(e);render();}},
    onDelete(i){const st=shown[i],snap=documentModel.saveSnapshot();try{const res=JSON.parse(documentModel.deletePictureControl(st.s,st.p,st.c));if(res.ok===false)throw Error(res.error);
      record.hwpStamps=record.hwpStamps.filter(x=>x!==st);for(const o of record.hwpStamps)if(o.s===st.s&&o.p===st.p&&o.c>st.c)o.c--;saveModel();pushUndo(snap);render();onMessage('도장을 지웠습니다. 되돌리려면 Ctrl+Z');}catch(e){documentModel.restoreSnapshot(snap);fail(e);render();}}});}
  function saveModel(){record.hwpEdited=new Blob([checkedBytes(documentModel,record.ext,HwpDocument)],{type:mime(record.ext)});delete record.hwpDraft;onChanged();}
  function pushUndo(snap){state.undo.push(snap);if(state.undo.length>40)state.undo.shift();state.redo=[];info();}
  function fail(error){const msg=String(error.message||error);onMessage(msg);$('.notice').textContent='수정을 저장하지 못했습니다: '+msg;}
  function properties(target,offset=0){const {sectionIndex:s,paragraphIndex:p,parentParaIndex:parent,cellPath:path}=target;
   const c=JSON.parse(path?.length?documentModel.getCellCharPropertiesAtByPath(s,parent,JSON.stringify(path),offset):documentModel.getCharPropertiesAt(s,p,offset));
   let para={};try{if(!path?.length)para=JSON.parse(documentModel.getParaPropertiesAt(s,p));else if(path.length===1){const t=path[0];para=JSON.parse(documentModel.getCellParaPropertiesAt(s,parent,t.controlIndex,t.cellIndex,t.cellParaIndex));}}catch{}
   return{char:c,para,style:{font:c.fontFamily,size:c.fontSize/100,color:c.textColor,bold:c.bold,italic:c.italic,underline:c.underline,strike:c.strikethrough,align:para.alignment||'left'}};
  }
  function cursor(target,offset=0){return JSON.parse(target.cellPath?.length?documentModel.getCursorRectByPathNear(target.sectionIndex,target.parentParaIndex,JSON.stringify(target.cellPath),offset,state.page):documentModel.getCursorRect(target.sectionIndex,target.paragraphIndex,offset));}
  function selectionRects(target){const n=Array.from(paragraphText(documentModel,target)).length,{sectionIndex:s,paragraphIndex:p,parentParaIndex:parent,cellPath:path}=target;return JSON.parse(path?.length?documentModel.getSelectionRectsInCellByPath(s,parent,JSON.stringify(path),path.at(-1).cellParaIndex,0,path.at(-1).cellParaIndex,n):documentModel.getSelectionRects(s,p,0,p,n)).filter(r=>r.pageIndex===state.page);}
  function positionEditor(){const edit=state.edit;if(!edit)return;const {target,area}=edit,c=cursor(target),page=JSON.parse(documentModel.getPageInfo(state.page)),props=properties(target),rects=selectionRects(target),size=Math.max(8,props.char.fontSize/100*4/3);
   let x=page.bodyLeft,y=c.y,width=page.bodyRight-page.bodyLeft,height=size*1.4;
   if(c.cellBounds){x=c.cellBounds.x+Math.min(6.8,c.cellBounds.w/8);width=c.cellBounds.w-Math.min(13.6,c.cellBounds.w/4);}
   else if(rects.length){x=Math.min(...rects.map(r=>r.x));width=Math.min(page.bodyRight-x,Math.max(...rects.map(r=>r.x+r.width))-x);}
   if(rects.length){y=Math.min(...rects.map(r=>r.y));height=Math.max(height,Math.max(...rects.map(r=>r.y+r.height))-y);}
   width=Math.max(25,width);let lineHeight=Math.max(size*1.15,size*(props.para.lineSpacingType==='Percent'?(props.para.lineSpacing||130)/100:1.3));
   Object.assign(area.style,{left:x+'px',top:(y-1)+'px',width:width+'px',fontFamily:`"${props.char.fontFamily||'함초롬바탕'}"`,fontSize:size+'px',fontWeight:props.char.bold?'bold':'normal',fontStyle:props.char.italic?'italic':'normal',color:props.char.textColor||'#000',textAlign:props.para.alignment||'left',lineHeight:lineHeight+'px',textDecoration:[props.char.underline?'underline':'',props.char.strikethrough?'line-through':''].join(' '),height:'1px'});
   area.style.height=Math.max(height+4,area.scrollHeight||lineHeight)+'px';
  }
  function syncTools(){const target=state.target;$('#hwpTableAction').disabled=!(target?.cellPath?.length===1);$('#hwpDone').disabled=!state.edit;
   if(target){try{formatting.sync(properties(target,Math.min(target.charOffset||0,Array.from(paragraphText(documentModel,target)).length)).style);}catch{}}
   if(target?.cellPath?.length){const c=target.cellPath.at(-1);try{const cell=JSON.parse(documentModel.getCellInfoByPath(target.sectionIndex,target.parentParaIndex,JSON.stringify(target.cellPath)));$('#hwpCellLabel').textContent=`표 · ${cell.row+1}행 ${cell.col+1}열${target.cellPath.length>1?' · 중첩 표 글 수정':''}`;}catch{$('#hwpCellLabel').textContent='표 셀 선택';}}
   else $('#hwpCellLabel').textContent='표 셀을 선택하세요';info();
  }
  function commit(){const edit=state.edit;if(!edit||edit.composing)return true;const after=edit.area.value.replace(/\r/g,''),before=paragraphText(documentModel,edit.target);if(before===after){delete record.hwpDraft;return true;}
   record.hwpDraft={target:edit.target,page:state.page,text:after};if(after.length>100000){fail(Error('한 문단은 10만 자 이내로 입력해 주세요.'));onChanged();return false;}
   const snapshot=documentModel.saveSnapshot();try{replaceParagraph(documentModel,edit.target,before,after);saveModel();if(!edit.changed){pushUndo(edit.snapshot);edit.changed=true;}render();return true;}catch(e){documentModel.restoreSnapshot(snapshot);fail(e);onChanged();return false;}
  }
  state.flush=commit;state.finish=finish;
  function finish(){if(!commit())return false;if(state.edit?.composing)return false;state.edit?.area.remove();state.edit=null;syncTools();return true;}
  function openTarget(target,text){if(!finish())return;state.target=target;const before=paragraphText(documentModel,target),area=ui.createElement('textarea');area.id='hwpInlineEditor';area.className='hwp-inline-editor';area.setAttribute('aria-label',target.cellPath?.length?'표 셀 내용 바로 편집':'본문 바로 편집');area.value=text??before;area.spellcheck=false;content.append(area);
   state.edit={target,area,snapshot:documentModel.saveSnapshot(),changed:false,composing:false};positionEditor();syncTools();
   const capture=()=>{if(state.edit?.area===area){state.edit.selection=[area.selectionStart,area.selectionEnd];state.lastCaret={target,offset:Array.from(area.value.slice(0,area.selectionStart)).length};}};
   area.addEventListener('compositionstart',()=>{state.edit.composing=true;});area.addEventListener('compositionend',()=>{if(state.edit?.area!==area)return;state.edit.composing=false;commit();capture();});
   area.addEventListener('input',()=>{record.hwpDraft={target,page:state.page,text:area.value};if(!state.edit.composing)commit();capture();});for(const type of ['select','keyup','mouseup','touchend'])area.addEventListener(type,capture);
   area.addEventListener('keydown',e=>{if(e.isComposing||state.edit?.composing)return;if(e.key==='Escape'||(e.key==='Enter'&&(e.ctrlKey||e.metaKey))){e.preventDefault();e.stopPropagation();finish();}else if(e.key==='Tab'&&target.cellPath?.length===1){e.preventDefault();nextCell(e.shiftKey?-1:1);}});
   area.addEventListener('blur',e=>{capture();if(e.relatedTarget?.closest('#toolbar'))return;queueMicrotask(()=>{if(active===state&&state.edit?.area===area&&ui.activeElement!==area&&!ui.activeElement?.closest('#toolbar'))finish();});});
   area.focus();const at=Array.from(before).slice(0,target.charOffset||0).join('').length;area.setSelectionRange(Math.min(at,area.value.length),Math.min(at,area.value.length));capture();if(text!=null)commit();
  }
  function openAt(x,y){try{if(JSON.parse(documentModel.hitTestHeaderFooter(state.page,x,y)).hit||JSON.parse(documentModel.hitTestFootnote(state.page,x,y)).hit){onMessage('머리말·꼬리말·각주 편집은 아직 지원하지 않습니다.');return;}
   const target=JSON.parse(documentModel.hitTest(state.page,x,y));if(target.sectionIndex==null||target.paragraphIndex==null)return;if(target.parentParaIndex!=null&&!target.cellPath?.length)throw Error('편집할 문단 위치를 확인하지 못했습니다.');openTarget(target);
  }catch(e){fail(e);}}
  function mode(edit){if(!finish())return;state.mode=edit?'edit':'view';pan.enable(!edit);$('#hwpView').classList.toggle('active',!edit);$('#hwpEdit').classList.toggle('active',edit);$('#hwpView').setAttribute('aria-pressed',String(!edit));$('#hwpEdit').setAttribute('aria-pressed',String(edit));content.classList.toggle('hwp-editing',edit);tablebar.hidden=formatting.box.hidden=!edit;$('#hwpDone').hidden=!edit;
   $('.notice').textContent=edit?'글자·빈 표 셀을 눌러 그 자리에서 입력하세요. 글자를 선택해 서식을 바꾸고, 표 편집 메뉴로 행·열을 수정할 수 있습니다. Tab: 다음 셀 · Ctrl+Z: 취소 · Esc: 입력 완료':'HWP / HWPX 보기 · 두 손가락 확대·축소, 한 손가락 이동. 편집은 T 바로 편집을 누르세요. 기기에 없는 글꼴은 대체됩니다.';
  }
  let touchStart=null,touchIds=new Set(),touchBlocked=false;
  const down=e=>{if(state.mode!=='edit'||e.target.closest('textarea')||e.button>0)return;touchIds.add(e.pointerId);if(touchIds.size>1||e.isPrimary===false){touchBlocked=true;touchStart=null;return;}touchStart={id:e.pointerId,x:e.clientX,y:e.clientY};};
  const up=e=>{if(state.mode==='edit'&&!touchBlocked&&touchStart?.id===e.pointerId&&Math.hypot(e.clientX-touchStart.x,e.clientY-touchStart.y)<7){const r=content.getBoundingClientRect();openAt((e.clientX-r.left)/pan.scale,(e.clientY-r.top)/pan.scale);}touchIds.delete(e.pointerId);touchStart=null;if(!touchIds.size)touchBlocked=false;};
  content.addEventListener('pointerdown',down);content.addEventListener('pointerup',up);content.addEventListener('pointercancel',e=>{touchIds.delete(e.pointerId);touchStart=null;touchBlocked=touchIds.size>0;});
  function applyFormat(key,value){const target=state.target;if(!target){onMessage('먼저 수정할 글자나 표 셀을 누르세요.');return;}if(!commit())return;const edit=state.edit,area=edit?.area,sel=edit?.selection||[0,0],text=paragraphText(documentModel,target),lo=sel[0]===sel[1]?0:Array.from(text.slice(0,sel[0])).length,hi=sel[0]===sel[1]?Array.from(text).length:Array.from(text.slice(0,sel[1])).length;
   const snap=documentModel.saveSnapshot();try{const {sectionIndex:s,paragraphIndex:p,parentParaIndex:parent,cellPath:path}=target;if(key==='align'){if(path?.length>1)throw Error('중첩 표의 정렬 변경은 아직 지원하지 않습니다.');result(path?.length?documentModel.applyParaFormatInCell(s,parent,path[0].controlIndex,path[0].cellIndex,path[0].cellParaIndex,JSON.stringify({alignment:value})):documentModel.applyParaFormat(s,p,JSON.stringify({alignment:value})));}else{if(!hi)throw Error('글자를 먼저 입력한 후 서식을 지정해 주세요.');const change=key==='font'?{fontId:documentModel.findOrCreateFontId(value)}:{[({size:'fontSize',color:'textColor',strike:'strikethrough'})[key]||key]:key==='size'?Math.round(value*100):value};result(path?.length?documentModel.applyCharFormatInCellByPath(s,parent,JSON.stringify(path),lo,hi,JSON.stringify(change)):documentModel.applyCharFormat(s,p,lo,hi,JSON.stringify(change)));}
    saveModel();pushUndo(snap);if(edit){edit.snapshot=documentModel.saveSnapshot();edit.changed=false;}render();syncTools();if(area){area.focus();area.setSelectionRange(...sel);}
   }catch(e){documentModel.restoreSnapshot(snap);fail(e);}
  }
  function tableContext(){const t=state.target;if(t?.cellPath?.length!==1)throw Error('일반 표의 셀을 먼저 선택하세요.');const c=t.cellPath[0];return{t,c,s:t.sectionIndex,p:t.parentParaIndex,k:c.controlIndex,cell:JSON.parse(documentModel.getCellInfo(t.sectionIndex,t.parentParaIndex,c.controlIndex,c.cellIndex)),dims:JSON.parse(documentModel.getTableDimensions(t.sectionIndex,t.parentParaIndex,c.controlIndex))};}
  function tableAction(action){if(!action||!finish())return;let snap;
   try{const {s,p,k,cell,dims}=tableContext();snap=documentModel.saveSnapshot();let raw;
    if(action==='rowAbove'||action==='rowBelow')raw=documentModel.insertTableRow(s,p,k,action==='rowBelow'?cell.row+cell.rowSpan-1:cell.row,action==='rowBelow');
    else if(action==='colLeft'||action==='colRight')raw=documentModel.insertTableColumn(s,p,k,action==='colRight'?cell.col+cell.colSpan-1:cell.col,action==='colRight');
    else if(action==='deleteRow'){if(dims.rowCount<=1)throw Error('마지막 행은 삭제할 수 없습니다.');raw=documentModel.deleteTableRow(s,p,k,cell.row);}
    else if(action==='deleteCol'){if(dims.colCount<=1)throw Error('마지막 열은 삭제할 수 없습니다.');raw=documentModel.deleteTableColumn(s,p,k,cell.col);}
    else if(action==='mergeRight'||action==='mergeDown'){let endRow=cell.row+cell.rowSpan-1,endCol=cell.col+cell.colSpan-1;if(action==='mergeRight')endCol++;else endRow++;if(endRow>=dims.rowCount||endCol>=dims.colCount)throw Error('합칠 이웃 셀이 없습니다.');raw=documentModel.mergeTableCells(s,p,k,cell.row,cell.col,endRow,endCol);}
    else if(action==='split'){if(cell.rowSpan===1&&cell.colSpan===1)throw Error('이미 나누어진 셀입니다. 합친 셀을 선택하세요.');raw=documentModel.splitTableCell(s,p,k,cell.row,cell.col);}
    else return;result(raw);saveModel();pushUndo(snap);state.target=null;render();syncTools();onMessage('표를 수정했습니다. Ctrl+Z로 되돌릴 수 있습니다.');
   }catch(e){if(snap!=null)documentModel.restoreSnapshot(snap);fail(e);render();}
  }
  function nextCell(direction){if(!finish())return;try{const {t,s,p,k,c}=tableContext(),boxes=JSON.parse(documentModel.getTableCellBboxes(s,p,k,state.page)).sort((a,b)=>a.row-b.row||a.col-b.col),index=boxes.findIndex(b=>b.cellIdx===c.cellIndex),next=boxes[index+direction];if(!next){onMessage(direction>0?'표의 마지막 셀입니다.':'표의 첫 셀입니다.');return;}state.page=next.pageIndex;render();openTarget({...t,paragraphIndex:0,charOffset:0,cellPath:[{...c,cellIndex:next.cellIdx,cellParaIndex:0}]});}catch(e){fail(e);}}
  function undo(redo=false){if(!finish())return;const from=redo?state.redo:state.undo,to=redo?state.undo:state.redo;if(!from.length)return;const snap=documentModel.saveSnapshot();try{documentModel.restoreSnapshot(from.at(-1));saveModel();from.pop();to.push(snap);state.target=null;render();syncTools();}catch(e){documentModel.restoreSnapshot(snap);fail(e);}}
  /* v1.1.0: 도장(그림)을 입력 중인 위치에 넣습니다. 크기는 화면 픽셀(96dpi) 기준입니다. */
  state.insertPicture=(bytes,w,h,nw,nh,stampSrc)=>{const t=state.edit?.target||state.lastCaret?.target||state.target;const off=state.edit?Array.from(state.edit.area.value.slice(0,state.edit.area.selectionStart)).length:(state.lastCaret?.target===t?state.lastCaret.offset:0);
   if(!t)throw Error('도장을 찍을 위치(문단 또는 표 칸)를 먼저 누르세요.');if(!finish())throw Error('입력 중인 글자를 확정한 뒤 다시 시도하세요.');
   const snap=documentModel.saveSnapshot(),HU=7200/96,cell=!!t.cellPath?.length;let at=null;try{at=cursor(t,off);}catch{}
   try{const sid='도장-'+Math.random().toString(36).slice(2,8);const raw=documentModel.insertPicture(t.sectionIndex,cell?t.parentParaIndex:t.paragraphIndex,off,cell?JSON.stringify(t.cellPath):'',bytes,Math.round(w*HU),Math.round(h*HU),nw,nh,'png',sid);const r=JSON.parse(raw);if(r.ok===false)throw Error(r.error||'도장을 넣지 못했습니다.');(record.hwpStamps??=[]).push({s:t.sectionIndex,p:r.paraIdx,c:r.controlIdx,id:sid,src:stampSrc});
    /* 실제 도장처럼 글자 위에 겹쳐 찍습니다: 커서 위치를 가운데로 '글 앞으로' 배치 */
    if(at&&!cell){try{documentModel.setPictureProperties(t.sectionIndex,r.paraIdx,r.controlIdx,JSON.stringify({textWrap:'InFrontOfText',allowOverlap:true,treatAsChar:false,horzRelTo:'Paper',vertRelTo:'Paper',horzAlign:'Left',vertAlign:'Top',horzOffset:Math.max(0,Math.round((at.x-w*0.35)*HU)),vertOffset:Math.max(0,Math.round((at.y+at.height/2-h/2)*HU))}));}catch(e){console.warn('도장 위치 지정 실패',e);}}
    saveModel();pushUndo(snap);render();return true;}
   catch(e){documentModel.restoreSnapshot(snap);throw e;}};
  state.command=name=>{if(name==='undo'||name==='redo')undo(name==='redo');/* v1.1.0: 새 문서는 첫 문단에서 바로 입력을 시작합니다. */else if(name==='start'){mode(true);try{openTarget({sectionIndex:0,paragraphIndex:0});}catch(e){fail(e);}}};
  const key=e=>{if(active!==state||state.mode!=='edit'||e.isComposing||state.edit?.composing)return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();e.stopImmediatePropagation();undo(e.key.toLowerCase()==='y'||e.shiftKey);}};
  ui.addEventListener('keydown',key,true);state.cleanup=()=>ui.removeEventListener('keydown',key,true);
  $('#hwpTableAction').onchange=e=>{const action=e.target.value;e.target.value='';tableAction(action);};$('#hwpDone').onclick=finish;
  $('#hwpView').onclick=()=>mode(false);$('#hwpEdit').onclick=()=>mode(true);$('#hwpUndo').onclick=()=>undo();$('#hwpRedo').onclick=()=>undo(true);
  $('#hwpMinus').onclick=()=>pan.zoom(pan.scale/1.25);$('#hwpPlus').onclick=()=>pan.zoom(pan.scale*1.25);$('#hwpFit').onclick=()=>pan.fit();$('#hwpAll').onclick=()=>pan.fit(true);
  $('#hwpPrev').onclick=()=>{if(finish()){state.target=null;state.page--;render(true);syncTools();}};$('#hwpNext').onclick=()=>{if(finish()){state.target=null;state.page++;render(true);syncTools();}};
  let viewWidth=viewport.clientWidth;state.resize=new ResizeObserver(()=>{if(viewport.isConnected&&viewport.clientWidth!==viewWidth){viewWidth=viewport.clientWidth;pan.fit();}});state.resize.observe(viewport);
  mode(!!globalThis.matchMedia?.('(pointer:fine)').matches);render(true);syncTools();if(record.hwpDraft){const draft=record.hwpDraft;state.page=draft.page;mode(true);render(true);openTarget(draft.target,draft.text);onMessage('마지막 입력 내용을 복구했습니다.');}
 }catch(e){documentModel?.free();if(token!==generation)return;active?.cleanup?.();active=null;$('.notice').textContent='문서 열기 실패';$('#docStatus').textContent='문서 열기 실패';$('#toolbar').innerHTML='';$('#editorBody').innerHTML='<div class="workspace"><div class="paper hwp-error"><h2>한글 문서를 열 수 없습니다</h2><p id="hwpLoadError"></p><p>암호·배포용·손상된 파일은 지원하지 않을 수 있습니다. 원본 파일은 그대로 보관됩니다.</p><button class="primary" data-export="original">원본 파일 저장</button></div></div>';$('#hwpLoadError').textContent=String(e.message||e);onMessage('문서 열기에 실패했습니다. 화면의 안내를 확인해 주세요.');}
}
export function flush(){return active?.flush?.()??true;}
export function command(name){active?.command?.(name);}
export function insertPicture(bytes,w,h,nw,nh,src){if(!active?.insertPicture)throw Error('한글 문서를 먼저 열어 주세요.');return active.insertPicture(bytes,w,h,nw,nh,src);}
export function currentSvg(){if(!active)throw Error('한글 문서를 먼저 열어 주세요.');if(!flush())throw Error('저장되지 않은 입력을 먼저 확인해 주세요.');return Fonts.embedSvgFonts(active.doc.renderPageSvg(active.page));}

export function historyState(){return{canUndo:!!active?.undo.length,canRedo:!!active?.redo.length};}
export function finishEditing(){return active?.finish?.()??false;}
