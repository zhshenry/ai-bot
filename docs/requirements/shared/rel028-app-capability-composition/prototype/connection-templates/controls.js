window.connectionTemplateControls = (() => {
const icons={"CircleCheck":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-circle-check\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"m9 12 2 2 4-4\"></path></svg>","FileText":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"19\" height=\"19\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-file-text\" aria-hidden=\"true\"><path d=\"M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z\"></path><path d=\"M14 2v4a2 2 0 0 0 2 2h4\"></path><path d=\"M10 9H8\"></path><path d=\"M16 13H8\"></path><path d=\"M16 17H8\"></path></svg>","MessagesSquare":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"19\" height=\"19\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-messages-square\" aria-hidden=\"true\"><path d=\"M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z\"></path><path d=\"M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1\"></path></svg>","Activity":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"19\" height=\"19\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-activity\" aria-hidden=\"true\"><path d=\"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2\"></path></svg>","History":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"19\" height=\"19\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-history\" aria-hidden=\"true\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"></path><path d=\"M3 3v5h5\"></path><path d=\"M12 7v5l4 2\"></path></svg>","ChevronDown":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chevron-down\" aria-hidden=\"true\"><path d=\"m6 9 6 6 6-6\"></path></svg>","ChevronRight":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chevron-right\" aria-hidden=\"true\"><path d=\"m9 18 6-6-6-6\"></path></svg>","ChevronLeft":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chevron-left\" aria-hidden=\"true\"><path d=\"m15 18-6-6 6-6\"></path></svg>","RefreshCw":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-refresh-cw\" aria-hidden=\"true\"><path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\"></path><path d=\"M21 3v5h-5\"></path><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\"></path><path d=\"M8 16H3v5\"></path></svg>","PanelsTopLeft":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-panels-top-left\" aria-hidden=\"true\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"></rect><path d=\"M3 9h18\"></path><path d=\"M9 21V9\"></path></svg>","ShieldCheck":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-shield-check\" aria-hidden=\"true\"><path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"></path><path d=\"m9 12 2 2 4-4\"></path></svg>","Sun":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-sun\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"4\"></circle><path d=\"M12 2v2\"></path><path d=\"M12 20v2\"></path><path d=\"m4.93 4.93 1.41 1.41\"></path><path d=\"m17.66 17.66 1.41 1.41\"></path><path d=\"M2 12h2\"></path><path d=\"M20 12h2\"></path><path d=\"m6.34 17.66-1.41 1.41\"></path><path d=\"m19.07 4.93-1.41 1.41\"></path></svg>","Moon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-moon\" aria-hidden=\"true\"><path d=\"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401\"></path></svg>","FolderOpen":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"19\" height=\"19\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-folder-open\" aria-hidden=\"true\"><path d=\"m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2\"></path></svg>","LayoutGrid":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-layout-grid\" aria-hidden=\"true\"><rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"></rect><rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\"></rect><rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\"></rect><rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"></rect></svg>","Monitor":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-monitor\" aria-hidden=\"true\"><rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\"></rect><line x1=\"8\" x2=\"16\" y1=\"21\" y2=\"21\"></line><line x1=\"12\" x2=\"12\" y1=\"17\" y2=\"21\"></line></svg>"};
const logo="<svg width=\"37\" height=\"37\" viewBox=\"0 0 256 260\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M239.184 106.203a64.716 64.716 0 0 0-5.576-53.103C219.452 28.459 191 15.784 163.213 21.74A65.586 65.586 0 0 0 52.096 45.22a64.716 64.716 0 0 0-43.23 31.36c-14.31 24.602-11.061 55.634 8.033 76.74a64.665 64.665 0 0 0 5.525 53.102c14.174 24.65 42.644 37.324 70.446 31.36a64.72 64.72 0 0 0 48.754 21.744c28.481.025 53.714-18.361 62.414-45.481a64.767 64.767 0 0 0 43.229-31.36c14.137-24.558 10.875-55.423-8.083-76.483Zm-97.56 136.338a48.397 48.397 0 0 1-31.105-11.255l1.535-.87 51.67-29.825a8.595 8.595 0 0 0 4.247-7.367v-72.85l21.845 12.636c.218.111.37.32.409.563v60.367c-.056 26.818-21.783 48.545-48.601 48.601Zm-104.466-44.61a48.345 48.345 0 0 1-5.781-32.589l1.534.921 51.722 29.826a8.339 8.339 0 0 0 8.441 0l63.181-36.425v25.221a.87.87 0 0 1-.358.665l-52.335 30.184c-23.257 13.398-52.97 5.431-66.404-17.803ZM23.549 85.38a48.499 48.499 0 0 1 25.58-21.333v61.39a8.288 8.288 0 0 0 4.195 7.316l62.874 36.272-21.845 12.636a.819.819 0 0 1-.767 0L41.353 151.53c-23.211-13.454-31.171-43.144-17.804-66.405v.256Zm179.466 41.695-63.08-36.63L161.73 77.86a.819.819 0 0 1 .768 0l52.233 30.184a48.6 48.6 0 0 1-7.316 87.635v-61.391a8.544 8.544 0 0 0-4.4-7.213Zm21.742-32.69-1.535-.922-51.619-30.081a8.39 8.39 0 0 0-8.492 0L99.98 99.808V74.587a.716.716 0 0 1 .307-.665l52.233-30.133a48.652 48.652 0 0 1 72.236 50.391v.205ZM88.061 139.097l-21.845-12.585a.87.87 0 0 1-.41-.614V65.685a48.652 48.652 0 0 1 79.757-37.346l-1.535.87-51.67 29.825a8.595 8.595 0 0 0-4.246 7.367l-.051 72.697Zm11.868-25.58 28.138-16.217 28.188 16.218v32.434l-28.086 16.218-28.188-16.218-.052-32.434Z\" /></svg>";
function showCodexLogin(dialog,logo,method,onSuccess,onCancel,account,onMismatch){
 let timer,deadline,code,expired;
 const icon=(body,size=16)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
 const cross=icon('<path d="M6 6l12 12M6 18L18 6"/>',18);
 const arrow=icon('<path d="M13 5h6v6m0-6L9 15M10 6H5v13h13v-5"/>');
 const browser='<svg class="loginPicture" aria-hidden="true" width="100" height="65" viewBox="0 0 100 65" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="24" y="12" width="65" height="49" rx="8" fill="var(--sky)" stroke="none"/><rect x="12" y="4" width="66" height="48" rx="8" fill="var(--card)"/><path d="M13 16h64M20 10h1m5 0h1m5 0h1"/><rect x="24" y="26" width="23" height="4" rx="2" fill="var(--line)" stroke="none"/><rect x="24" y="36" width="34" height="4" rx="2" fill="var(--line)" stroke="none"/><circle cx="72" cy="43" r="16" fill="currentColor" stroke="var(--card)" stroke-width="3"/><path d="M67 48l10-10m-10 0h10v10" stroke="var(--card)" stroke-width="2"/></svg>';
 const btn=(op,label,style='')=>'<button type="button" class="'+style+'" data-login="'+op+'">'+label+'</button>';
 const title=text=>'<h2 tabindex="-1" id="loginTitle">'+text+'</h2>';
 function clear(){clearInterval(timer);timer=null}
 function release(e){if(e&&dialog.open)return;clear();dialog.removeEventListener('click',act);dialog.removeEventListener('cancel',cancel);dialog.removeEventListener('close',release)}
 function cancel(e){e?.preventDefault();release();dialog.close();onCancel()}
 function tick(){
  const left=Math.max(0,Math.ceil((deadline-Date.now())/1000));
  if(!left){clear();expired=true;render('device');return}
  dialog.querySelector('time').textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0')
 }
 function choose(name){
  clear();method=name;expired=false;
  if(name==='device'){code='DEMO-'+(4820+(showCodexLogin.serial=(showCodexLogin.serial||0)+1));deadline=Date.now()+600000}
  render(name)
 }
 function render(name){
  clear();
  let content='',demo='',alt='';
  if(name==='web'){
   content=browser+title('等待网页登录')+'<p>请在浏览器中登录 ChatGPT。<br>登录后，AI Bot 会自动验证连接。</p>'+btn('page','重新打开登录页'+arrow,'go');
   alt=btn('device','使用设备码')+btn('terminal','在终端登录');
   demo=btn('success','模拟登录完成')
  }else if(name==='device'){
   content=title('使用设备码登录')+'<p>请在 OpenAI 登录页输入下方设备码。</p>'+
    '<div class="loginCode"><b>'+(expired?'———':code)+'</b>'+(expired?'':btn('copy','复制'))+'</div>'+
    (expired?'<p class="expires expired">设备码已过期，请获取新码。</p>'+btn('device','获取新设备码','go'):
    '<p class="expires">有效期剩余 <time></time>　·　请勿分享设备码</p>'+btn('page','打开登录页'+arrow,'go'));
   alt=btn('web','使用网页登录')+btn('terminal','在终端登录');
   if(!expired)demo=btn('expire','模拟过期')+btn('success','模拟授权完成')
  }else if(name==='terminal'){
   content='<div class="loginPicture">'+icon('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/>',42)+'</div>'+title('在终端登录')+'<p>请在 Codex CLI 中完成登录。<br>完成后，AI Bot 会自动验证连接。</p>'+btn('launch','打开终端','go');
   alt=btn('web','使用网页登录')+btn('device','使用设备码');demo=btn('success','模拟登录完成')
  }else if(name==='page'){
   content=browser+title('模拟官方授权页')+'<p>确认使用示例账号「'+account+'」登录 Codex。</p>'+btn('success','模拟确认授权','go');
   alt=btn('back','返回 AI Bot');demo=btn('other','模拟账号不符')+btn('decline','模拟拒绝')
  }else if(name==='decline'){
   content=title('已取消授权')+'<p>本次登录未生效，保留原连接和已安装组件。</p>'+btn(method,'重新登录','go');
   alt=btn(method==='device'?'web':'device','换一种方式')
  }
  dialog.className='dialog loginPreview';
  dialog.setAttribute('aria-labelledby','loginTitle');
  dialog.innerHTML='<div class="loginHead">'+logo+'<strong>Codex 命令行工具</strong><button class="dismiss" aria-label="取消登录" data-login="cancel">'+cross+'</button></div><div class="loginMain">'+content+'<div class="alt">'+alt+'</div></div><div class="demoBar"><span>仅演示，不会实际登录</span><div>'+demo+'</div></div>';
  if(!dialog.open)dialog.showModal();
  dialog.querySelector('h2').focus({preventScroll:true});
  if(name==='device'&&!expired){timer=setInterval(tick,1000);tick()}
 }
 function act(e){
  e.stopPropagation();
  const target=e.target.closest('[data-login]');if(!target)return;
  const op=target.dataset.login;
  if(op==='cancel')return cancel();
  if(method==='device'&&!expired&&Date.now()>=deadline&&['page','copy','success','back'].includes(op))return tick();
  if(op==='other'){release();onMismatch();return}
  if(op==='success'){release();onSuccess();return}
  if(op==='copy'){target.textContent='已模拟复制';return}
  if(op==='launch'){target.textContent='等待终端登录';return}
  if(op==='expire'){deadline=0;return tick()}
  if(op==='back')return render(method);
  if(op==='page'||op==='decline')return render(op);
  choose(op)
 }
 dialog.addEventListener('click',act);
 dialog.addEventListener('cancel',cancel);
 dialog.addEventListener('close',release);
 choose(method)
}
return { icons, logo, showCodexLogin }
})()
