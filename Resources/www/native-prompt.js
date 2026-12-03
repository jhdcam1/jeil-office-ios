window.jeilPrompt = (title, initial = '') => new Promise(resolve => {
  const dialog = document.createElement('dialog');
  const heading = document.createElement('h2'); heading.textContent = title;
  const input = document.createElement('input'); input.value = initial; input.setAttribute('aria-label', title);
  Object.assign(input.style,{width:'100%',padding:'12px',border:'1px solid #dce4d5',borderRadius:'8px'});
  const actions = document.createElement('div'); actions.className='dialog-actions';
  const cancel=document.createElement('button'),ok=document.createElement('button');
  cancel.className='secondary';cancel.textContent='취소';ok.className='primary';ok.textContent='확인';
  const finish=value=>{dialog.close();dialog.remove();resolve(value)};
  cancel.onclick=()=>finish(null);ok.onclick=()=>finish(input.value);
  dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null)});
  input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();finish(input.value)}};
  actions.append(cancel,ok);dialog.append(heading,input,actions);document.body.append(dialog);dialog.showModal();input.focus();input.select();
});
