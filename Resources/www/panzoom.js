// Local document scaling: the toolbar stays fixed while the document moves.
export function createPanZoom({viewport,content,spacer,onScale=()=>{},onTap=()=>{}}){
 let scale=1,width=1,height=1,enabled=true,points=new Map(),gesture=null,moved=false;
 const clamp=x=>Math.min(4,Math.max(.01,x));
 function paint(){content.style.transform=`scale(${scale})`;spacer.style.width=`${width*scale}px`;spacer.style.height=`${height*scale}px`;onScale(scale);}
 function zoom(next,x=viewport.clientWidth/2,y=viewport.clientHeight/2){
  const old=scale;scale=clamp(next);const px=(viewport.scrollLeft+x)/old,py=(viewport.scrollTop+y)/old;paint();viewport.scrollLeft=px*scale-x;viewport.scrollTop=py*scale-y;
 }
 function local(e){const r=viewport.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
 function geometry(){const a=[...points.values()];return a.length>=2?{x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2,d:Math.max(1,Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y))}:{...a[0],d:0};}
 function reset(){gesture=points.size?{...geometry(),scale,left:viewport.scrollLeft,top:viewport.scrollTop}:null;}
 function down(e){if(!enabled||e.button>0)return;const p=local(e);points.set(e.pointerId,p);if(points.size===1)moved=false;else moved=true;reset();viewport.setPointerCapture?.(e.pointerId);e.preventDefault();}
 function move(e){if(!enabled||!points.has(e.pointerId))return;points.set(e.pointerId,local(e));const g=geometry();if(!gesture)return;
  if(points.size>=2){const old=gesture.scale;scale=clamp(old*g.d/gesture.d);paint();viewport.scrollLeft=(gesture.left+gesture.x)/old*scale-g.x;viewport.scrollTop=(gesture.top+gesture.y)/old*scale-g.y;moved=true;}
  else{const dx=g.x-gesture.x,dy=g.y-gesture.y;if(Math.hypot(dx,dy)>6)moved=true;viewport.scrollLeft=gesture.left-dx;viewport.scrollTop=gesture.top-dy;}e.preventDefault();
 }
 function up(e){if(!points.has(e.pointerId))return;const p=local(e),tap=!moved&&points.size===1&&gesture&&Math.hypot(p.x-gesture.x,p.y-gesture.y)<=6;points.delete(e.pointerId);reset();if(tap)onTap((viewport.scrollLeft+p.x)/scale,(viewport.scrollTop+p.y)/scale);}
 function cancel(e){moved=true;points.delete(e.pointerId);reset();}
 // v1.1.0: PC에서 Ctrl+마우스 휠로 커서 위치를 기준으로 확대·축소합니다.
 function wheel(e){if(!e.ctrlKey)return;e.preventDefault();const p=local(e);zoom(scale*Math.exp(-Math.max(-60,Math.min(60,e.deltaY))*0.004),p.x,p.y);}
 viewport.addEventListener('wheel',wheel,{passive:false});
 for(const [type,fn] of Object.entries({pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:cancel}))viewport.addEventListener(type,fn);
 return {get scale(){return scale;},zoom,fit(all=false){zoom(Math.min(1,(viewport.clientWidth-2)/width,...(all?[(viewport.clientHeight-2)/height]:[])),0,0);viewport.scrollLeft=0;viewport.scrollTop=0;},size(w,h){width=Math.max(1,w);height=Math.max(1,h);paint();},enable(v){enabled=v;points.clear();gesture=null;viewport.style.touchAction=v?'none':'pan-x pan-y pinch-zoom';viewport.style.cursor=v?'grab':'auto';},destroy(){viewport.removeEventListener('wheel',wheel);for(const [type,fn] of Object.entries({pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:cancel}))viewport.removeEventListener(type,fn);}};
}
