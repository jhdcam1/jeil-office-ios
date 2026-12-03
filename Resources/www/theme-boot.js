// 첫 화면이 그려지기 전에 테마를 적용해 깜박임을 막습니다.
try{var t=JSON.parse(localStorage.getItem('jeil-theme')||'"system"');document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t}catch(e){}
