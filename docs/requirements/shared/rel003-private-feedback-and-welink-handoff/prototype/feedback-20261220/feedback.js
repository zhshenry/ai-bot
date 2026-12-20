const query = new URLSearchParams(location.search);
const dialog = document.querySelector('#feedback'), picker = document.querySelector('#picker');
const opener = document.querySelector('#open');
const sample = '打开设置再返回聊天后，输入框里还没发出的文字消失了。希望能保留草稿，切回来可以接着写。';
const examples = [
  {name:'聊天窗口.png',url:'../../../rel005-upstream-retirement-and-identity/evidence/chat-axis-20261218/daylight.png'},
  {name:'设置页面.png',url:'../feedback-images/public/samples/settings.png'}
];
const demo = query.has('demo');
const available = query.get('mode') !== 'offline';
const company = query.get('mode') === 'welink' || query.get('mode') === 'login';
let loggedIn = query.get('mode') !== 'login', checking = false, timer;
let mode = 'auto', screen = 'edit', chosen, viewer, previous, imageIndex, sent, imageError = '';
let draft = {text:demo ? sample : '', images:demo ? [...examples] : []};
const historyRows = [
  {text:'希望搜索结果能直接定位到对应的消息。', state:'处理中', time:'昨天 16:42', images:[]},
  {text:'设置窗口缩小时，底部按钮显示不完整。', state:'已解决', time:'12 月 16 日', images:[examples[1]]},
  {text:'能否在切换对话时保留未发送的图片？', state:'已提交', time:'12 月 12 日', images:[]}
];
const clock = () => new Date().toTimeString().slice(0,5);
let checkedAt = clock();
const esc = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const I = window.icons;
const btn = (id,label,cls='',attr='') => '<button type="button" data-action="'+id+'" class="'+cls+'" '+attr+'>'+label+'</button>';
const icon = (action,name,label,cls='') => btn(action,I[name],'icon '+cls,'aria-label="'+label+'" title="'+label+'"');
function header(title,history=false,back=false) {
  return '<header>'+(back?icon('back','ChevronLeft','返回','back'):'')+'<h1 tabindex="-1" id="heading">'+title+'</h1>'+
    (history?btn('history',I.History+'反馈记录','history')+'<i class="divider"></i>':'')+icon('close','X','关闭','close')+'</header>';
}
function thumbs(record,editable=false) {
  return '<div class="thumbs">'+record.images.map((pic,i) => '<div class="thumb">'+
    btn('view-'+i,'<img src="'+pic.url+'" alt="'+esc(pic.name)+'">','photo','title="查看 '+esc(pic.name)+'"')+
    (editable?btn('remove-'+i,I.X,'remove','aria-label="移除 '+esc(pic.name)+'"'):'')+'</div>').join('')+'</div>';
}
function editor() {
  const count=draft.images.length;
  return header('问题反馈',true)+'<main><div class="field"><textarea aria-label="问题描述" maxlength="4000" placeholder="遇到了什么问题？也欢迎分享你的建议。">'+esc(draft.text)+'</textarea>'+
    thumbs(draft,true)+'<div class="bar">'+btn('add',I.ImagePlus+'添加图片'+(count?' '+count+'/5':''),'attach','title="支持粘贴或拖入 PNG、JPEG、WebP、GIF，最多 5 张，每张 5 MB" '+(count===5?'disabled':''))+
    '<span class="hint">'+(count?'':'或直接粘贴截图')+'</span><span class="counter">'+draft.text.length+' / 4000</span></div></div>'+
    (imageError?'<p role="alert" class="note error">'+esc(imageError)+'</p>':'')+
    '<p hidden id="privacy" class="note">仅附带你填写的内容、所选图片和脱敏诊断信息（应用版本、系统及近期操作）。不会自动收集聊天、文件、音频或屏幕。发送前可以核对内容。</p></main>'+
    '<footer>'+btn('privacy',I.ShieldCheck+'仅 AI Bot 维护人员可见'+I.ChevronDown,'privacy','aria-expanded="false" aria-controls="privacy"')+
    btn('review','预览反馈'+I.ArrowRight,'primary',draft.text.trim()?'':'disabled')+'</footer>';
}
function details() {
  return '<details><summary>'+I.ChevronDown+'反馈详情</summary><p>反馈编号　'+(chosen?.id || 'fb2c18de-0815-4fe4-aa67-4cb592fdcf31')+'<br>AI Bot 0.2.4-rc.9 · Windows 11<br>近期操作　打开设置、关闭设置<br>已隐藏设备路径与账号信息。</p></details>';
}
function method() {
  const transfer = mode==='welink' || (mode==='auto' && company);
  const name = transfer?'转交维护人':available?'在线提交':'仅保存在本机';
  const status = checking?'正在检测…':available?'反馈通道可用':'反馈通道不可用';
  const menu = '<div class="menu" id="methods" hidden>' + [['auto','自动选择'],['online','在线提交'],...(company?[['welink','转交维护人']]:[])].map(([k,v])=>btn('method-'+k,v+(k===mode?I.Check:''))).join('')+'</div>';
  const row = '<div class="section"><div class="row">'+btn('menu',(checking?I.Clock3:transfer?I.MessageCircle:available?I.CloudUpload:I.FolderDown)+(checking?'检测中':name)+I.ChevronDown,'method','aria-expanded="false" aria-controls="methods" '+(checking?'disabled':''))+
    '<span class="status" role="status">'+(checking?'':'<i class="dot '+(available?'':'warn')+'"></i>')+status+(available&&!checking?' · '+checkedAt:'')+(checking?'':icon('retry','RefreshCw','重新检测'))+'</span></div>'+menu;
  let copy = '', action = btn('send',I.Send+'确认发送','primary');
  if(checking) action=btn('send','等待检测','primary','disabled');
  else if(!available) {
    copy='暂时无法发送。可在「反馈记录」里找到草稿，稍后再试。';
    action=btn('save','保存草稿','primary');
  } else if(transfer) {
    copy='仅通过 WeLink 发送摘要。请将'+(draft.images.length?'含图片的 ZIP 包':'完整反馈包')+'另行发给维护人 z00545972。';
    action=loggedIn?btn('summary',I.Send+'发送摘要','primary'):btn('login',I.QrCode+'扫码登录','primary');
    if(!loggedIn)copy='请先登录 WeLink，再确认发送摘要。完整反馈包需另行转交。';
  }
  return row+(copy?'<p class="route-copy">'+copy+'</p>':'')+details()+'</div></main><footer>'+btn('edit',I.ArrowLeft+'返回修改','quiet')+action+'</footer>';
}
function review() {
  return header('确认反馈')+'<main class="review"><p class="description">'+esc(draft.text)+'</p>'+thumbs(draft)+
    '<p class="mini inline">'+I.ShieldCheck+(draft.images.length?'请确认截图中没有敏感信息':'仅 AI Bot 维护人员可见')+'</p>'+method();
}
function history() {
  return header('反馈记录',false,true)+'<main class="historyList">'+historyRows.map((item,i)=>btn('record-'+i,
    '<span><b>'+esc(item.text)+'</b><span class="trail mini"><span class="'+(item.state==='已解决'?'done':'')+'">'+item.state+'</span>· '+item.time+
    (item.images.length?' · '+item.images.length+' 张图片':'')+'</span></span>'+I.ChevronRight)).join('')+'</main>';
}
function record() {
  return header('反馈详情',false,true)+'<main class="review"><p class="mini">'+chosen.state+' · '+chosen.time+'</p><p class="description">'+esc(chosen.text)+'</p>'+thumbs(chosen)+details()+'</main>'+
    '<footer>'+btn('history','返回记录','quiet')+(chosen.state==='草稿'?btn('resume','继续填写'+I.ArrowRight,'primary'):'')+'</footer>';
}
function receipt() {
  const text=sent==='summary'?'摘要已发送':sent==='save'?'草稿已保存':'反馈已提交';
  return header('问题反馈')+'<main class="receipt">'+I.CircleCheck+'<h2>'+text+'</h2><p class="quiet">'+(sent==='summary'?'完整反馈包仍需另行转交。':'可在「反馈记录」中查看。')+'</p><p class="mini">演示结果，未向任何人发送内容。</p></main><footer>'+btn('history',I.History+'反馈记录','quiet')+btn('edit','完成','primary')+'</footer>';
}
function show(next, focus) {
  screen=next;
  if(next!=='record'&&next!=='viewer')chosen=null;
  if(next==='viewer') {
    const pic = viewer.images[imageIndex];
    dialog.innerHTML=header('查看图片',false,true)+'<main class="viewer"><img alt="" src="'+pic.url+'"><p class="quiet">'+esc(pic.name)+'</p></main>';
  } else if(next==='login') {
    dialog.innerHTML=header('登录 WeLink',false,true)+'<main class="review"><p>正式版会在这里显示登录二维码。原型仅演示完成登录后的确认步骤。</p></main><footer>'+btn('review','返回','quiet')+btn('logged','模拟登录成功','primary')+'</footer>';
  } else dialog.innerHTML=({edit:editor,review,history,record,receipt})[next]();
  if(!dialog.open)dialog.showModal();
  const target=focus?dialog.querySelector('[data-action="'+focus+'"]'):null;
  (target||dialog.querySelector('textarea')||dialog.querySelector('h1')).focus({preventScroll:true});
  if(screen==='edit')dialog.querySelector('textarea').oninput=e=>{
    draft.text=e.target.value;
    dialog.querySelector('.counter').textContent=draft.text.length+' / 4000';
    dialog.querySelector('[data-action=review]').disabled=!draft.text.trim();
  };
}
function add(files) {
  imageError='';
  for(const f of files) {
    if(draft.images.length===5){imageError='最多添加 5 张图片。';break}
    if(!['image/png','image/jpeg','image/webp','image/gif'].includes(f.type)){imageError='请选择 PNG、JPEG、WebP 或 GIF 图片。';continue}
    if(f.size>5*1024*1024){imageError='每张图片不能超过 5 MB。';continue}
    draft.images.push({name:f.name||'截图',url:URL.createObjectURL(f)});
  }
  show('edit');
}
function dismiss(){
  if(screen==='viewer')return show(previous,'view-'+imageIndex);
  if(screen==='login')return show('review','login');
  clearTimeout(timer); checking=false;
  dialog.close();opener.focus();
}
function toggle(b,id){
  const p=document.getElementById(id);p.hidden=!p.hidden;
  b.setAttribute('aria-expanded',String(!p.hidden));b.classList.toggle('expanded',!p.hidden);
}
function keepDraft(){
  if(!draft.text.trim())return;
  if(!historyRows.includes(draft)){draft.time=clock();draft.state='草稿';historyRows.unshift(draft)}
}
dialog.onclick=e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  const [action,key]=b.dataset.action.split('-');
  switch(action) {
    case 'add': picker.click();break;
    case 'remove': draft.images.splice(+key,1);imageError='';show('edit','add');break;
    case 'view': previous=screen;viewer=chosen||draft;imageIndex=+key;show('viewer');break;
    case 'close': if(screen==='edit'||screen==='review')keepDraft();dismiss();break;
    case 'back': if(screen==='viewer'||screen==='login')dismiss();else show(screen==='record'?'history':'edit');break;
    case 'privacy':toggle(b,'privacy');break;
    case 'menu':toggle(b,'methods');break;
    case 'method':mode=key;show('review','menu');break;
    case 'review':keepDraft();show('review');break;
    case 'retry':
      checking=true;show('review');
      timer=setTimeout(()=>{checking=false;checkedAt=clock();if(screen==='review')show('review','retry')},850);break;
    case 'record': chosen=historyRows[+key];show('record');break;
    case 'resume': draft=chosen;show('edit');break;
    case 'history':keepDraft();show('history');break;
    case 'login':show('login');break;
    case 'logged':loggedIn=true;show('review','summary');break;
    case 'edit':show('edit');break;
    case 'save':case 'summary':case 'send':
      keepDraft();sent=action;draft.state=action==='save'?'草稿':action==='summary'?'摘要已发送 · 待转交':'已提交';
      draft={text:'',images:[]};imageError='';show('receipt');break;
  }
};
function escapeDialog(e){
  e.preventDefault();
  const menu=dialog.querySelector('#methods:not([hidden])');
  if(menu){const b=dialog.querySelector('[data-action=menu]');toggle(b,'methods');b.focus();return}
  if(screen==='edit'||screen==='review')keepDraft();dismiss();
}
dialog.oncancel=escapeDialog;
dialog.onkeydown=e=>{if(e.key==='Escape'&&!e.isComposing)escapeDialog(e)};
picker.onchange=()=>{add([...picker.files]);picker.value=''};
dialog.onpaste=e=>{if(screen==='edit'&&e.clipboardData.files.length){e.preventDefault();add(e.clipboardData.files)}};
dialog.ondragover=e=>{e.preventDefault();dialog.querySelector('.field')?.classList.add('drag')};
dialog.ondragleave=()=>dialog.querySelector('.field')?.classList.remove('drag');
dialog.ondrop=e=>{e.preventDefault();if(screen==='edit')add(e.dataTransfer.files)};
opener.onclick=()=>show('edit');
document.documentElement.dataset.theme=query.get('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
if(query.get('page')==='history')show('history');
else if(demo&&query.get('page')==='review'){keepDraft();show('review')}
else show('edit');
