// Per-open-document history. Original file bytes are never put in snapshots.
export function createHistory(initial,{limit=30,maxBytes=24*1024*1024,now=()=>Date.now()}={}){
 let current=JSON.stringify(initial),undo=[],redo=[],lastGroup=null,lastTime=0;
 const copy=()=>JSON.parse(current);
 function prune(){let bytes=0;undo=undo.reverse().filter((s,i)=>{bytes+=s.length*2;return i<limit&&bytes<=maxBytes}).reverse();}
 return{
  get canUndo(){return undo.length>0},get canRedo(){return redo.length>0},
  capture(value,group=null){const next=JSON.stringify(value);if(next===current)return false;const time=now();if(!group||group!==lastGroup||time-lastTime>700||!undo.length){undo.push(current);prune();}current=next;redo=[];lastGroup=group;lastTime=time;return true;},
  undo(){if(!undo.length)return null;redo.push(current);current=undo.pop();lastGroup=null;return copy();},
  redo(){if(!redo.length)return null;undo.push(current);current=redo.pop();lastGroup=null;return copy();},
  boundary(){lastGroup=null},get value(){return copy()}
 };
}
