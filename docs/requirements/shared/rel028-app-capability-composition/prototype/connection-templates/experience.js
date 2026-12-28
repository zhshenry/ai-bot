const { icons, logo, showCodexLogin } = window.connectionTemplateControls
const el=id=>document.getElementById(id), page=el('page'), box=el('box'), login=el('auth')
const svg=path=>'<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'
Object.assign(icons,{
 desktop:icons.Monitor, cli:svg('M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3 M6 9l3 3-3 3m6 0h5'),
 web:svg('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20'),
 api:svg('M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18'),
 local:svg('M3 3h18v7H3zM3 14h18v7H3zM6 6.5h1m-1 11h1'),
 mcp:svg('M13 8V5a3 3 0 1 0-6 0v3H3v5h2a3 3 0 0 1 0 6H3v2h15v-6h1a3 3 0 0 0 0-6h-1V8z'),
 tune:svg('M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0'),
 warn:svg('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7v6m0 4h.01'),
 down:svg('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v11m-4-4 4 4 4-4'),
 off:svg('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 12h8'),
 close:svg('M6 6l12 12M18 6 6 18')
})
const types={desktop:'桌面客户端',cli:'命令行工具',web:'网页版',mcp:'MCP 服务',api:'开发接口（API）',local:'本地服务（Local）'}
const apps={
 codex:['Codex',['desktop','cli'],'开发会话与任务','#222'],
 buddy:['WorkBuddy',['desktop'],'签到、会话与桌面控制','#3279dd'],
 claude:['Claude Code',['cli'],'委派和跟进编程任务','#c76a49'],
 expense:['差旅报销',['web','mcp'],'报销单与审批进度','#287765'],
 stock:['库存管理',['web','api'],'查库存与出入库明细','#8461c0'],
 docs:['文档检索',['api','local'],'检索资料与摘要','#246ebd'],
 library:['本地知识库',['mcp','local'],'检索本机索引','#af6729']
}
const scenes={new:'未安装',detected:'已有程序',login:'待登录',ready:'已连接',expired:'授权过期',fault:'检测异常',paused:'已停用',retry:'安装失败',verify:'验证失败'}
const fields={web:'网站地址',api:'接口地址',local:'服务地址',mcp:'服务地址'}
const caps={
 desktop:[['MessagesSquare','会话历史','查看最近的会话和所属项目。'],['FileText','会话内容','读取已获授权的对话。'],['Activity','实时运行状态','核实当前会话的任务进度。']],
 buddy:[['CircleCheck','每日签到','检查签到结果，按授权执行签到。'],['MessagesSquare','会话历史','查看已授权的会话。'],['Monitor','桌面控制','经审批后操作桌面客户端。']],
 cli:[['cli','编程任务','在指定项目中启动新任务。'],['MessagesSquare','会话历史','查看命令行工具中已授权的会话。'],['Activity','任务进度','跟进 AI Bot 发起的任务。']],
 expense:[['FileText','报销单查询','按日期和单号查找报销单。'],['Activity','审批进度','查看当前审批环节及处理时间。']],
 stock:[['LayoutGrid','库存查询','按仓库和货号查看可用库存。'],['History','出入库明细','查看指定日期的变动记录。']],
 docs:[['FolderOpen','文档检索','按关键词检索可访问的资料。'],['FileText','读取摘要','查看文档摘要和更新时间。']],
 library:[['FolderOpen','索引查询','在所选资料库中检索文档。'],['Activity','索引状态','查看上次索引时间和条目数。']]
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(op,label,style='',attrs='')=>'<button data-op="'+op+'" class="'+style+'" '+attrs+'>'+label+'</button>'
const icon=(op,id,name)=>btn(op,icons[id],'','title="'+name+'" aria-label="'+name+'"')
const pill=(text,tone='')=>'<span class="pill '+tone+'">'+text+'</span>'
const opt=(v,label,selected)=>'<option value="'+v+'" '+(selected?'selected':'')+'>'+label+'</option>'
const brand=id=>'<span class="brand">'+(id==='codex'?logo:id==='buddy'?'<img src="workbuddy.png" alt="">':'<strong style="color:'+apps[id][3]+'">'+(id==='claude'?'✳':apps[id][0][0])+'</strong>')+'</span>'
const tabName=t=>types[t].replace(/（.+）$/,suffix=>'<span class="suffix">'+suffix+'</span>')
const marks={new:['down',''],paused:['off',''],ready:['CircleCheck','good'],detected:['down',''],checking:['RefreshCw',''],idle:['off','']}
const mark=s=>'<span class="state '+(marks[s]?.[1]??'warn')+'" title="'+(scenes[s]||'检测中')+'">'+icons[marks[s]?.[0]||'warn']+'</span>'
scenes.idle='未连接'
const row=(ico,name,desc,end='',accent='')=>'<div class="row"><span class="ic '+accent+'">'+icons[ico]+'</span><div class="grow"><h3>'+name+'</h3><p>'+desc+'</p></div>'+end+'</div>'
const step=(ico,title,value='')=>'<div class="step">'+icons[ico]+'<div class="grow">'+title+'</div>'+value+'</div>'
const light=body=>'<div class="light">'+body+'</div>'
const data={}
let app='codex',type='desktop',single=false,list=false,filter='',only=false,scroll=0,toastTimer,timer,focusOrigin,trial,back,closing=false
const title=()=>apps[app][0], native=()=>['desktop','cli'].includes(type), localMcp=()=>type==='mcp'&&app==='library'
const product=()=>app==='codex'?'Codex '+(type==='cli'?'CLI':'Desktop'):title()
const modelNames=()=>app==='codex'?['gpt-6.3-astra','示例模型 B']:['默认模型 A','示例模型 B']
const methods=()=>single?[type]:apps[app][1]
const connectorPackages={
 'codex/cli':{id:'codex',version:'1.2.0'},
 'codex/desktop':{id:'codex-desktop',version:'1.2.0'},
 'buddy/desktop':{id:'workbuddy-desktop',version:'1.1.0'},
 'claude/cli':{id:'claude',version:'1.1.0'}
}
function instance(scene,id=app,t=type){
 const fresh=['new','retry'].includes(scene),active=['ready','fault','expired','paused'].includes(scene)
 const path='C:\\Tools\\'+id+'\\'+id+'.exe'
 return {scene,hasToken:t==='api'&&active,name:'林晓',pkgVersion:connectorPackages[id+'/'+t]?.version??'1.2.0',stamp:'19:58',open:scene==='login',path:fresh?'':path,managed:false,installed:active||['login','idle'].includes(scene),
 signed:active&&scene!=='expired',model:0,runtime:'history',feature:0,disabled:[],addr:t==='mcp'&&id==='library'?'library-mcp --stdio':t==='local'?'127.0.0.1:8018':'https://'+id+'.example.invalid/'+(t==='web'?'':t),problem:'',version:'v0.180.0'}
}
function current(t=type,id=app){
 const key=id+'/'+t
 return data[key]??=instance(key==='codex/desktop'?'ready':'new',id,t)
}
const active=q=>q.scene==='ready'&&q.disabled.length<3
const connected=t=>active(current(t))
const state=t=>current(t).busy?'checking':current(t).scene
function scene(s){
 if(s==='token'&&type==='mcp'&&!localMcp()){scene('new');current().tokenMode=true;return}
 if(!Object.hasOwn(scenes,s))return
 data[app+'/'+type]={...instance(s),pkgVersion:current().pkgVersion}
 if(s==='fault')current().problem=errors()[0]
 if(s==='verify')current().failVerify=true
}
function errors(){
 return {desktop:['桌面客户端未运行','未找到程序','身份未核实'],cli:['程序路径失效','登录已过期','连接超时'],web:['网站不可达','登录已过期'],mcp:['服务不可达','未发现工具','缺少工具权限'],api:['认证失败','权限不足','接口超时'],local:['服务未启动','端口不通','版本不兼容']}[type]
}
function options(){
 const s=current()
 const extra=app==='codex'&&type==='desktop'?{history:'仅有历史',partial:'部分可见',live:'实时可用',timeout:'查询超时'}:type==='cli'?{lost:'模型下架',empty:'列表为空',failed:'读取失败',long:'长名称',custom:'自定义供应商'}:{}
 const list=Object.entries(scenes).filter(([v])=>v!=='fault'&&(native()||v!=='detected')&&((type!=='local'&&!localMcp())||!['login','expired'].includes(v)))
 if(native()&&app!=='buddy')extra.reuse='已有程序和登录态'
 if(type==='mcp'&&!localMcp())extra.token='令牌认证 · 首次连接'
 const val=s.tokenMode&&s.scene==='new'?'token':s.variant||s.problem||s.scene
 return '<select id="sample" aria-label="应用和连接方式">'+Object.entries(apps).map(([id,[label,ts]])=>'<optgroup label="'+label+'">'+ts.map(t=>opt(id+'/'+t,label+' · '+types[t],app===id&&type===t)).join('')+'</optgroup>').join('')+'</select>'+
 '<select id="scene" aria-label="模拟状态">'+[...list,...Object.entries(extra),...errors().map(x=>[x,x])].map(([k,label])=>opt(k,label,k===val)).join('')+'</select>'+
 btn('single',single?'单方式':'全部方式','','aria-pressed="'+single+'" title="切换单方式与多方式"')
}
function methodRow(t){
 const q=current(t),ok=active(q)
 const action=ok?'断开连接':'添加连接'
 const status=ok?'已连接':q.problem||scenes[q.scene]
 const pending=q.installed&&q.pkgVersion!==latest
 const info=q.installed?'v'+q.pkgVersion+(pending?'<span>→</span><span class="next">v'+latest+'</span>':'<span class="good">已是最新</span>'):q.scene==='detected'?'已检测到程序':'未安装连接器'
 const update=pending?btn('release-'+t,q.updating?'更新中':'更新','upgrade',q.updating?'aria-disabled="true" aria-label="'+types[t]+'连接器更新中"':'aria-label="更新'+types[t]+'连接器"'):''
 const primary=btn('pick-'+t,action,ok?'sec':'pri','aria-label="'+types[t]+' · '+action+'"')
 return '<div class="method" role="group" data-method="'+t+'" aria-label="'+types[t]+'，'+esc(status)+'"><span class="ic">'+icons[t]+'</span><div class="methodTitle">'+types[t]+(q.installed?mark(state(t)):'')+'</div><div class="version">'+info+'</div><div class="methodActions">'+update+primary+'</div></div>'
}
function updatePackage(t){
 const q=current(t),owner=app
 if(!q.installed||q.updating||q.pkgVersion===latest)return
 function refreshRow(){
  const row=el('menu')?.querySelector('[data-method="'+t+'"]')
  if(!row)return
  const focus=row.contains(document.activeElement)
  row.outerHTML=methodRow(t)
  if(focus)el('menu').querySelector('[data-op="'+(q.updating?'release-':'pick-')+t+'"]').focus({preventScroll:true})
 }
 q.updating=true
 refreshRow()
 setTimeout(()=>{
  q.updating=false
  q.pkgVersion=latest
  if(app!==owner||!el('menu')||current(t)!==q)return
  refreshRow()
  const count=methods().filter(id=>current(id).installed&&current(id).pkgVersion!==latest).length
  if(!count)el('menu').querySelector('.pkgHint')?.remove()
  const status=el('menu').querySelector('.pkgRefresh [role=status]')
  if(status?.textContent)status.textContent=count?count+' 个可更新':'已是最新'
  const value=type===t&&document.querySelector('#settings [data-op=pkg]')?.previousElementSibling
  if(value){
   value.textContent=value.dataset.full='v'+latest
  }
  toast(types[t]+'连接器已模拟更新至 v'+latest)
 },650)
}
function render(focus){
 el('tip').hidden=true
 el('bar').innerHTML=(list?'':options())+'<div class="grow"></div><small>离线原型 · 模拟数据</small>'+icon('theme',document.documentElement.classList.contains('night')?'Sun':'Moon','切换主题')+icon('reset','RefreshCw','重置演示')
 if(list){
  page.innerHTML='<div class="flex"><h1 class="grow">应用与连接器</h1>'+icon('close','close','关闭')+'</div><div class="search"><input id="find" aria-label="搜索应用" placeholder="搜索应用" value="'+esc(filter)+'">'+btn('only','已连接','sec','aria-pressed="'+only+'"')+'</div><div class="grid" id="grid"></div>'
  grid()
 }else{
  const q=current(),ts=methods(),n=ts.filter(t=>connected(t)).length
  const installed=ts.filter(t=>current(t).installed)
  const tabs=ts.map(t=>btn('tab-'+t,icons[t]+'<span>'+tabName(t)+'</span>'+mark(state(t)),'','role="tab" id="tab-'+t+'" aria-selected="'+(t===type)+'" aria-controls="panel" tabindex="'+(t===type?0:-1)+'" aria-label="'+types[t]+'，'+(scenes[state(t)]||'检测中')+'"')).join('')
  page.innerHTML='<div class="crumb flex">'+btn('back',icons.LayoutGrid+'应用与连接器')+icons.ChevronRight+'<span class="grow">'+title()+'</span><span class="host">本机 · Windows</span>'+icon('close','close','关闭')+'</div>'+
  '<header>'+brand(app)+'<div class="grow"><h1>'+title()+'</h1><div class="flex">'+pill(n?'已连接':'未连接',n?'good':'')+'<small>'+n+' / '+ts.length+' 种连接方式</small></div></div>'+
  '<div class="actions"><div class="launch">'+btn('menu','连接器管理'+icons.ChevronDown,'pri','aria-expanded="false" aria-controls="menu"')+'<div id="menu" class="menu" role="group" aria-label="连接器管理" hidden>'+(installed.length?'<div class="pkgHead">连接方式'+versionCheck(installed)+'</div>':'')+ts.map(t=>methodRow(t)).join('')+updateHint(installed)+'</div></div></header>'+
  '<div class="tabs" role="tablist" aria-label="连接方式">'+tabs+'</div><div id="panel" role="tabpanel" aria-labelledby="tab-'+type+'">'+
  content(q)+'</div>'
 }
 if(focus)document.querySelector(focus)?.focus({preventScroll:true})
}
function grid(){
 el('grid').innerHTML=Object.entries(apps).map(([id,[label,ts,desc]])=>{
 const ok=ts.some(t=>active(current(t,id)))
 if(only&&!ok||!(label+ts.map(t=>types[t]).join('')).toLowerCase().includes(filter.toLowerCase()))return ''
 return btn('app-'+id,brand(id)+'<div class="grow"><h3>'+label+(ok?mark('ready'):'')+'</h3><p>'+ts.map(t=>types[t]).join(' · ')+'</p><p>'+desc+'</p></div>'+icons.ChevronRight,'app panel')
 }).join('')||'<p>没有匹配的应用</p>'
}

function content(q){
 const ok=active(q),disabled=q.disabled,desk=type==='desktop'&&app==='codex'
 const runtime={history:['未核实','仅读到会话历史，无法确认当前状态。'],partial:['部分可用','已核实 2 个会话，另有 1 个窗口状态未知。'],live:['可用','已核实本次查询的 3 个会话。'],timeout:['查询超时','实时查询超时，已保留会话历史。']}
 const data=caps[app==='buddy'?'buddy':native()?type:app]
 const rows=data.map(([i,name,desc],k)=>{
 let status=ok?'可用':({login:'待登录',expired:'授权过期',paused:'已停用',fault:'未核实',verify:'未核实'}[q.scene]||'未连接')
 if(desk&&k===2&&ok)[status,desc]=runtime[q.runtime]
 if(app==='buddy'&&ok&&disabled.includes(k))status='已断开'
 const [glyph,tone]=status==='可用'?['CircleCheck','good']:['未连接','已断开','已停用','未核实'].includes(status)?['off','muted']:['warn','warn']
 if(app==='buddy'&&ok)return row(i,name,desc,'<span class="state '+tone+'">'+icons[glyph]+status+'</span>'+btn('toggle-'+k,disabled.includes(k)?'恢复':'断开','sec'))
 return row(i,name,desc,'<span class="state '+tone+'">'+icons[glyph]+status+'</span>')
 }).join('')
 let body='<div class="heading"><h2>连接能力</h2><div class="grow"></div><small aria-live="polite">'+(q.busy?'检测中':'上次检测 '+q.stamp)+'</small>'+icon('check','RefreshCw','重新检测当前连接')+'</div><div class="panel">'+rows+'</div>'
 if(ok&&type==='cli'){
 const names=modelNames(),hint={lost:'固定模型已不可用，请重新选择。',empty:'未返回模型，已保留原选择。',failed:'读取失败，已保留原选择。'}[q.variant]
 if(q.variant==='long')names[1]='enterprise-model-2026-12-extended-context-latest-production-development'
 body+='<section class="panel cliModel"><b><label for="cliModel">模型</label></b><select id="cliModel"><button><selectedcontent></selectedcontent></button>'+opt(0,'跟随 CLI · '+names[0],!q.model)+'<optgroup label="固定模型"><legend>固定模型</legend>'+names.map((x,k)=>q.lost&&k===1?'<option value="2" disabled '+(q.model===2?'selected':'')+'>'+x+' · 不可用</option>':opt(k+1,x,q.model===k+1)).join('')+'</optgroup></select>'+btn('read','读取模型','link')+'</section>'+(hint?'<p class="compact warn">'+hint+'</p>':'')
 }
 if(ok&&(desk||type==='web'&&app==='expense')){
 const msg=desk?['可回看近 10 分钟的提交、审批请求和中断记录。','请在 Codex 设置 → Hooks 核对并信任 AI Bot。','等待首条活动，历史记录仍可查看。','已记录最近活动，不能据此判断任务仍在运行。'][q.feature]:q.feature?'仅限报销站点，提交仍需审批。':'允许在报销站点内查找入口，固定表单仍可使用。'
 body+='<div class="heading"><h2>增强能力</h2><div class="grow"></div><small>可选</small></div><div class="panel">'+row(desk?'History':'web',desk?'最近活动记录':'网页版应用增强',msg,btn('feature',['启用增强','确认信任','检查活动','管理增强'][q.feature],q.feature?'sec':'pri'),'accent')+'</div>'
 }
 const issue=q.problem||({login:'待登录',expired:'授权过期',paused:'已停用',retry:'上次安装失败',verify:'上次验证失败'}[q.scene])||(native()&&!q.path?'未检测到 '+product():'')
 body+='<details class="panel" id="settings" '+(q.open?'open':'')+'><summary>'+icons.tune+'<span class="grow">连接设置</span>'+(issue?pill(issue,'warn'):'')+icons.ChevronDown+'</summary>'+settings(q)+'</details>'
 return body
}
function settings(q){
 const line=(name,value,act,label,path=false)=>{
 const v=esc(value),tail=value.split('\\').pop()
 return '<div class="setting"><span>'+name+'</span><div class="value'+(path?' mono':'')+'" data-full="'+v+'">'+(path&&tail!==value?'<span>'+esc(value.slice(0,-tail.length-1))+'</span><b>\\'+esc(tail)+'</b>':v)+'</div>'+(act?btn(act,label,'sec'):'')+'</div>'
 }
 const path=line('程序路径',q.path||'未指定','path',q.path?'更换路径':'指定路径',true)
 const account=line('登录账号',q.variant==='custom'?'自定义供应商 · 已验证':q.signed?'已登录 · '+q.name:q.scene==='expired'?'已过期 · '+q.name:'未登录',q.installed?'login':null,q.signed?'重新登录':'登录')
 const tokenStatus=q.hasToken?'已配置':'未配置'
 const endpoint=usesToken()?'<div class="setting"><span>'+(type==='api'?'接口配置':'服务配置')+'</span><div class="endpointInfo"><div class="value" data-full="'+esc(q.addr)+' · 访问令牌'+tokenStatus+'">'+esc(q.addr)+'</div><small class="'+(q.hasToken?'':'warn')+'"><span class="tokenName"><span class="longLabel">访问</span>令牌</span>'+tokenStatus+'</small></div>'+btn('endpoint','编辑','sec','aria-label="编辑'+fields[type]+'和访问令牌"')+'</div>':line(localMcp()?'启动命令':fields[type],q.addr,'address','编辑')
 const auth=usesToken()?'':
 line('认证方式',localMcp()?'本机进程':'网页登录',q.installed&&!localMcp()?'login':null,'重新认证')
 let rows=''
 if(native()){
 rows=path+(q.path?line('程序版本',q.version+(q.managed?' · AI Bot 托管':' · 本机'),q.managed?'update':null,'检查更新'):'')+(q.path&&app!=='buddy'?account:'')+line('配置目录','C:\\Users\\demo\\.'+app,'folder','打开目录',true)
 if(type==='desktop'&&['codex','buddy'].includes(app))rows+='<div class="setting startup"><span id="startupLabel">允许 Bot 自动启动应用</span>'+btn('auto','','','role="switch" aria-labelledby="startupLabel" aria-checked="'+!!q.auto+'"')+'</div>'
 }else if(type==='web')rows=endpoint+line('登录账号',q.signed?q.name:'未登录',q.installed?'login':null,q.signed?'重新登录':'登录')+line('登录状态',q.signed?'有效':q.scene==='expired'||q.problem==='登录已过期'?'已过期':'未验证','check','重新检测')
 else if(type==='api')rows=endpoint+auth+line('授权范围',active(q)?'只读 · '+title():q.problem==='权限不足'?'缺少只读权限':'尚未确认','scope','查看范围')+line('连接测试',q.problem||(active(q)?'通过':'待测试'),'check','测试连接')
 else if(type==='mcp')rows=endpoint+auth+line('服务状态',q.problem||(active(q)?'已连接':'待检测'),'check','检测服务')+line('工具列表',active(q)||q.problem==='缺少工具权限'?'已发现 2 个工具':q.problem==='未发现工具'?'未发现工具':'尚未确认','tools','查看工具')
 else rows=endpoint+line('服务版本',q.installed?'v2.1.0':'待检测','version','查看版本')+line('运行状态',q.problem||(active(q)?'运行中':'未核实'),'check','检测服务')
 if(q.installed)rows+=line('连接器','v'+q.pkgVersion,'pkg','检查更新')
 if(q.problem||q.scene==='paused')rows+=line('恢复连接',q.problem||'已停用','repair',app==='library'&&type==='local'&&q.problem==='服务未启动'?'启动服务':'处理')
 return rows
}
function toast(msg){
 clearTimeout(toastTimer);el('toast').textContent=msg
 toastTimer=setTimeout(()=>el('toast').textContent='',2400)
}
function modal(name,html,op='',label='',cancel=op?'取消':'关闭'){
 box.classList.remove('plan')
 box.innerHTML='<h2 id="dialogTitle">'+brand(app)+name+'</h2><div class="body"><div class="dialogContent">'+html+'</div></div><footer><small>仅演示</small>'+btn('cancel',cancel,'sec')+(op?btn(op,label,'pri'):'')+'</footer>'
 if(!box.open)box.showModal()
 box.querySelector('input,button')?.focus({preventScroll:true})
}
function finish(message=''){
 clearTimeout(timer);trial=null;back=null;box.close();box.innerHTML=''
 render(focusOrigin||'#tab-'+type)
 if(!document.activeElement.closest('main'))el('tab-'+type)?.focus({preventScroll:true})
 if(message)toast(message)
}
function cancel(){
 if(back){const fn=back;back=null;return fn()}
 if(trial?.started){
 clearTimeout(timer)
 const q=current()
 if(!active(q)){q.scene=q.installed?'idle':q.path?'detected':'new';q.open=true}
 trial=null;render()
 return modal('连接已暂停','<p>未完成的授权已取消。再次添加时会重新检测。</p>'+light(step('CircleCheck',q.installed?'连接器已保留':q.path?'程序已保留':'本次未安装组件')+step('off','尚未验证连接')),'start','继续连接')
 }
 finish()
}
const latest='1.2.1'
function updateHint(installed){
 return installed.some(t=>current(t).pkgVersion!==latest)?'<small class="pkgHint">仅更新连接器，不会更新主程序或本机客户端。</small>':''
}
function versionCheck(installed){
 if(!installed.length)return ''
 const text='检查连接器更新'
 return '<span class="pkgRefresh"><span role="status"></span>'+btn('versions',icons.RefreshCw,'','title="'+text+'" aria-label="'+text+'" data-targets="'+installed.join(',')+'"')+'</span>'
}
function checkVersions(button){
 if(button.getAttribute('aria-disabled')==='true')return
 const entries=button.dataset.targets.split(',').map(t=>current(t))
 const notice=button.previousElementSibling
 button.setAttribute('aria-disabled','true')
 notice.textContent='检查中'
 setTimeout(()=>{
  if(!button.isConnected)return
  const count=entries.filter(q=>q.pkgVersion!==latest).length
  notice.textContent=count?count+' 个可更新':'已是最新'
  button.removeAttribute('aria-disabled')
 },600)
}
function manage(){
 current().open=true
 render('#settings summary')
 el('settings').querySelector('summary').scrollIntoView({block:'nearest'})
}
function start(){
 const q=current()
 trial={cap:0,path:q.path,dir:'C:\\AI Bot\\cli\\'+app,addr:q.addr}
 setup()
}
function locationRow(trial,cli){
 const file=!!trial.path
 const path=trial.path||(cli?trial.dir:'')
 const pos=path.lastIndexOf('\\')
 const label=file?'程序路径':cli?'安装目录':'未检测到客户端'
 const action=file?btn('path','更换路径','sec'):cli?btn('dir','更改目录','sec'):btn('path','指定路径','sec')
 const value=path?'<span class="locationPath" title="'+esc(path)+'"><span>'+esc(path.slice(0,pos))+'</span><span>'+esc(path.slice(pos))+'</span></span>':'<small>可指定已安装的程序</small>'
 return '<div class="locationRow">'+icons.FolderOpen+'<div class="grow"><b>'+label+'</b>'+value+'</div>'+action+'</div>'
}
const usesToken=()=>type==='api'||(type==='mcp'&&current().tokenMode)
const demoTokens=['DEMO-AIBOT-8018','DEMO-AIBOT-9027']
const eye=svg('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0')
const hiddenEye=svg('M3 3l18 18M10 5a10 10 0 0 1 2 0c6.5 0 10 7 10 7a20 20 0 0 1-3 4M6 7a19 19 0 0 0-4 5s3.5 7 10 7a10 10 0 0 0 5-1M9 9a4 4 0 0 0 6 6')
function tokenField(){
 return '<div class="tokenField"><div class="flex"><label for="accessToken">访问令牌</label>'+btn('demoToken','填入示例','link')+'</div>'+
 '<div class="tokenBox"><input id="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="请输入示例令牌" aria-describedby="tokenHint">'+
 btn('revealToken',eye,'','aria-label="显示令牌"')+'</div><small id="tokenHint">仅限演示，请勿输入真实令牌。</small></div>'
}
function validToken(){
 const field=el('accessToken')
 if(demoTokens.includes(field.value.trim()))return true
 const hint=el('tokenHint')
 hint.setAttribute('role','alert')
 hint.textContent='请点击「填入示例」，仅接受演示令牌。'
 field.value=''
 field.focus()
 return false
}
const isDemoAddress=val=>/^https:\/\/(expense|stock|docs|demo|other|test)\.example\.invalid(\/(api|mcp)?)?$/.test(val)
function editEndpoint(){
 const q=current()
 const form='<div class="form"><label for="endpointUrl">'+fields[type]+'</label><input id="endpointUrl" autocomplete="off" spellcheck="false" value="'+esc(q.addr)+'" aria-describedby="addrHint"><small id="addrHint">仅限示例地址，例如 https://demo.example.invalid/'+type+'</small></div>'
 modal(type==='api'?'编辑接口配置':'编辑服务配置','<div class="endpointEditor">'+form+tokenField()+'</div>','saveEndpoint',active(q)?'保存并验证':'保存')
 const url=el('endpointUrl'),token=el('accessToken')
 function sync(){
  const same=url.value.trim()===q.addr
  token.placeholder=q.hasToken&&same?'已配置，留空保留原令牌':'请输入示例令牌'
  el('tokenHint').textContent=(q.hasToken&&!same?'地址已更改，请重新填写令牌。':'')+'仅限演示，请勿输入真实令牌。'
 }
 url.oninput=()=>{token.value='';sync()}
 sync()
 if(!q.hasToken)token.focus()
}
function saveEndpoint(){
 const q=current(),field=el('endpointUrl'),addr=field.value.trim()
 if(!isDemoAddress(addr)){
  el('addrHint').setAttribute('role','alert')
  el('addrHint').textContent='请使用示例地址，例如 https://demo.example.invalid/'+type
  field.focus()
  return
 }
 if(q.hasToken&&addr===q.addr&&!el('accessToken').value)return finish()
 if(!validToken())return
 if(active(q)){
  showProgress('verify')
  timer=setTimeout(()=>{q.addr=addr;q.hasToken=true;q.stamp=now();finish('已保存，连接验证通过')},500)
  return
 }
 q.addr=addr;q.hasToken=true
 finish('已保存连接配置')
}
function editToken(resume=false){
 const q=current()
 modal(q.hasToken?'更换令牌':'配置令牌','<div class="tokenEditor">'+light(step(type,fields[type]+'<p>'+esc(q.addr)+'</p>'))+tokenField()+'</div>',resume?'resumeToken':'saveToken',resume?'验证并连接':'保存')
 el('accessToken').focus()
}
function packageLabel(){
 const pkg=connectorPackages[app+'/'+type],version=current().pkgVersion
 const name=pkg?product():title()+' '+({web:'网页版',mcp:'MCP',api:'API',local:'本地服务'})[type]
 const tip=pkg?' title="包 ID · '+esc(pkg.id)+'"':''
 const demo=pkg?.version===version?'':'（演示）'
 return '<div class="pkgIdentity"'+tip+'>'+esc(name)+' 连接器 <small>v'+esc(version)+demo+'</small></div>'
}
function setup(){
 const q=current(),cli=type==='cli',desk=type==='desktop'
 const pending=!q.installed||cli&&!trial.path
 const field=localMcp()?'启动命令':fields[type]
 const manual=cli&&!trial.path?btn('path','指定程序路径','sec existingCli'):''
 let items=native()?step(type,product()+manual,trial.path?pill('复用','good'):pill(cli?'将安装':'未检测到','warn')):step(type,'<div class="siteTitle">'+field+btn('address','编辑','sec','aria-label="编辑'+field+'"')+'</div><p class="siteUrl">'+esc(trial.addr)+'</p>',pill('待验证'))
 if(usesToken()){
  const reuse=q.hasToken&&q.scene!=='expired'&&trial.addr===q.addr&&!trial.replaceToken
  items+=reuse?step('ShieldCheck','访问令牌<p>已配置 · ••••</p>',btn('replaceToken','更换令牌','sec')):'<div class="step tokenRow">'+icons.ShieldCheck+'<div class="grow">'+tokenField()+'</div></div>'
 }
 items+=step('PanelsTopLeft',packageLabel(),q.installed?pill('复用','good'):pill('将安装','warn'))
 let details=native()?locationRow(trial,cli):''
 const scope={desktop:'仅访问当前客户端和所选会话',cli:'仅读取本机配置',web:'限当前站点，提交需审批',mcp:'发现工具，不自动授予调用权限',api:'仅读取服务端已授权数据',local:'只读检测当前端口及服务版本'}[type]
 if(app==='buddy'){
 details='<div class="form"><label for="cap">本次连接</label><select id="cap">'+caps.buddy.map((c,k)=>opt(k,c[1],k===trial.cap)).join('')+'</select></div>'
 }
 if(native()&&app!=='buddy'){
  const known=q.signed&&trial.path===q.path
  items+=step('ShieldCheck','登录账号',known?pill(q.name+' · 复用','good'):pill('需要登录'))
 }
 const intro=type==='web'&&!q.installed?'使用独立浏览器环境，不影响日常浏览器登录。<br>':''
 const note=app==='buddy'?buddyScope(trial.cap):intro+scope
 modal('连接 '+title()+' '+types[type],light(items)+details+'<p class="muted scopeNote">'+icons.ShieldCheck+'<span>'+note+(native()&&app!=='buddy'?'，Bot 访问需单独授权。':'。Bot 授权单独确认。')+'</span></p>',desk&&!trial.path?'detect':'install',desk&&!trial.path?'重新检测':pending?'安装并连接':'继续连接')
 box.classList.add('plan')
 if(app!=='buddy'){
  const heading=el('dialogTitle')
  heading.tabIndex=-1
  heading.focus({preventScroll:true})
 }
}
function buddyScope(k){
 return ['仅签到，不读取会话','仅查看本地会话','先正常退出外部启动的客户端，控制仍需审批'][k]
}
function connectionSteps(phase,error=''){
 const rows=[]
 if(trial){
  if(native())rows.push(['program',product(),trial.installProgram?'已安装':'已复用','安装中'])
  rows.push(['package',packageLabel(),trial.installPackage?'已安装':'已复用','安装中'])
  if(usesToken())rows.push(['login','验证访问令牌','已验证','正在验证'])
  else if(type!=='local'&&!localMcp())rows.push(['login','登录 '+title(),trial.reuseLogin?'已复用':'已登录','等待登录'])
 }
 rows.push(['verify','验证连接','已连接','正在验证'])
 const at=rows.findIndex(([key])=>key===phase)
 const steps=rows.map(([,label,done,busy],i)=>{
  const state=i<at?'done':i>at?'waiting':error?'failed':'current'
  const icon=i<at?icons.CircleCheck:i>at?'':error?icons.warn:icons.RefreshCw
  const status=i<at?done:i>at?'':error||busy
  return '<li class="'+state+'"'+(i===at?' aria-current="step"':'')+'>'+icon+label+'<span>'+status+'</span></li>'
 })
 return '<ol class="sequence" aria-live="polite">'+steps.join('')+'</ol>'
}
function showProgress(phase){
 modal('正在连接 '+title(),connectionSteps(phase),'','','取消')
}
function progress(){
 const q=current()
 if(usesToken()&&el('accessToken')&&!validToken())return
 trial.started=true
 if((native()&&trial.path!==q.path)||(!native()&&trial.addr!==q.addr)){q.signed=false;q.feature=0;q.model=0}
 trial.reuseLogin=q.signed
 trial.installProgram??=type==='cli'&&!trial.path
 trial.installPackage=!q.installed
 function next(){
  if(type==='cli'&&!trial.path){
   showProgress('program')
   timer=setTimeout(()=>{
    q.path=trial.dir+'\\'+app+'.exe';q.managed=true;trial.path=q.path
    next()
   },650)
   return
  }
  if(!q.installed){
   showProgress('package')
   timer=setTimeout(()=>{
    if(q.scene==='retry'&&!q.retried){
     q.retried=true;trial.started=false
     return modal('连接器安装失败',connectionSteps('package','下载失败')+'<p>下载中断，已完成的步骤会保留。</p>','install','重试安装')
    }
    q.installed=true
    next()
   },650)
   return
  }
  if(native())q.path=trial.path
  else {q.addr=trial.addr}
  if(usesToken()){
   q.hasToken=true
   showProgress('login')
   timer=setTimeout(verify,500)
   return
  }
  if(q.signed||type==='local'||localMcp())return verify()
  q.scene='login';q.open=true
  showProgress('login')
  timer=setTimeout(auth,750)
 }
 next()
}
function verify(){
 const q=current()
 showProgress('verify')
 timer=setTimeout(()=>{
 if(q.failVerify){q.failVerify=false;q.scene='idle';return modal('验证未通过',connectionSteps('verify','验证超时')+'<p>连接超时。已安装组件会保留，无需重复登录。</p>','verify','重新验证')}
 if(app==='buddy'&&trial)q.disabled=[0,1,2].filter(i=>i!==trial.cap)
 q.signed=type!=='local'&&!localMcp()
 q.scene='ready';q.problem='';q.open=false;q.variant='';q.stamp=now()
 finish('已连接 · '+types[type])
 },500)
}
function mismatch(){
 modal('账号与原连接不符','<p>请使用原账号「'+current().name+'」重新登录。原连接、任务和授权保持不变。</p>','login','重新登录')
}
function auth(method='web'){
 if(usesToken())return editToken(true)
 const q=current()
 if(app==='codex'&&type==='cli'){
 box.close()
 return showCodexLogin(login,logo,method,()=>{login.close();verify()},()=>{if(trial)cancel();else finish('登录已取消')},q.name,()=>{login.close();mismatch()})
 }
 modal('确认账号','<p>请在'+(type==='desktop'?'桌面客户端':'浏览器')+'中确认当前账号。</p>'+light(step('ShieldCheck',q.name,types[type]))+btn('different','模拟账号不符','link'),'approved','模拟授权完成')
}
function edit(key){
 const target=trial||current()
 const labels={path:'程序路径',dir:'安装目录',address:localMcp()?'启动命令':fields[type]}
 const field=key==='address'?'addr':key
 if(trial)back=setup
 modal(labels[key],'<div class="form"><label for="input">'+labels[key]+'</label><input id="input" autocomplete="off" value="'+esc(target[field]||'C:\\Tools\\'+app+'\\'+app+'.exe')+'"><p class="muted" id="hint" role="alert">'+(key==='address'&&localMcp()?'仅允许 library-mcp --stdio 或 index-mcp --stdio。':key==='address'&&type==='local'?'请输入本机地址和端口，例如 127.0.0.1:8018。':key==='address'?'仅限示例地址，例如 https://demo.example.invalid/':'请使用模拟数据，不要输入真实凭据。')+'</p></div>','save-'+field,'确认并检测')
}
function save(key){
 const val=el('input').value.trim(),q=trial||current()
 const local=key==='addr'&&type==='local'
 const good=key==='path'?/^[A-Za-z]:\\.+\.exe$/i.test(val):key==='dir'?/^[A-Za-z]:\\/.test(val):local?/^(127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(val)&&Number(val.split(':')[1])<=65535:localMcp()?['library-mcp --stdio','index-mcp --stdio'].includes(val):isDemoAddress(val)
 if(!good){el('hint').textContent=local?'地址限 127.0.0.1 或 localhost，冒号后填写 1 至 65535 的端口。':'请使用不含凭据的示例值。';el('input').focus();return}
 if(q[key]===val)return trial?(back=null,setup()):finish()
 q[key]=val
 if(!trial&&usesToken())q.hasToken=false
 if(trial){back=null;return setup()}
 q.signed=false;q.managed=false;q.model=0;q.problem='';q.variant='';q.feature=0;q.scene=q.installed?'idle':native()?'detected':'new'
 finish('已保存，请重新连接')
}

function now(){return new Date().toTimeString().slice(0,5)}
function run(op,b){
 const q=current(),[verb,arg]=op.split('-')
 if(!box.open)focusOrigin=b.closest('.menu')?'[data-op=menu]':'[data-op="'+op+'"]'
 if(verb==='pick'&&connected(arg)){
 return modal('断开当前连接？','<p>仅断开'+title()+'的'+types[arg]+'。相关任务将不能继续使用此连接。保留程序和其他连接方式。</p>','confirmDisconnect-'+arg,'断开连接')
 }
 if(verb==='confirmDisconnect'){
 const target=current(arg)
 target.scene='idle';target.open=false;target.signed=false;target.hasToken=false;target.problem='';target.variant=''
 return finish('已断开')
 }
 if(verb==='tab'||verb==='pick'){
 type=arg;render('#tab-'+arg)
 if(verb==='pick'){
 focusOrigin='#tab-'+type
 const target=current()
 if(app==='buddy'&&!active(target)&&!target.problem&&!['paused','expired','login'].includes(target.scene))return start()
 if(target.scene==='expired'&&target.installed)return auth()
 if(target.problem||target.scene==='paused')return run('repair',b)
 if(target.installed&&target.scene==='login')return auth()
 start()
 }
 return
 }
 if(verb==='app'){scroll=window.scrollY;app=arg;type=apps[arg][1][0];single=false;list=false;render('#tab-'+type);window.scrollTo(0,0);return}
 if(verb==='save')return save(arg)
 if(verb==='release')return updatePackage(arg)
 if(verb==='toggle'){
 const off=q.disabled.includes(+arg)
 return modal((off?'连接':'断开')+caps.buddy[arg][1]+'？','<p>'+buddyScope(+arg)+'</p><p>仅处理这项能力，其余连接保持不变。</p>','capability-'+arg,off?'确认连接':'确认断开')
 }
 if(verb==='capability'){
 q.disabled=q.disabled.includes(+arg)?q.disabled.filter(k=>k!==+arg):[...q.disabled,+arg]
 if(q.disabled.length===3)q.scene='idle'
 return finish('已更新当前能力')
 }
 switch(op){
 case 'only':only=!only;render('[data-op=only]');break
 case 'theme':document.documentElement.classList.toggle('night');b.innerHTML=document.documentElement.classList.contains('night')?icons.Sun:icons.Moon;break
 case 'reset':location.reload();break
 case 'back':list=true;render();window.scrollTo(0,scroll);(document.querySelector('[data-op="app-'+app+'"]')||el('find')).focus({preventScroll:true});break
 case 'close':closing=true;page.innerHTML='<div class="flex"><h2 class="grow">已关闭应用详情</h2>'+btn('return','返回应用列表','pri')+'</div>';el('bar').hidden=true;page.querySelector('button').focus();break
 case 'return':closing=false;el('bar').hidden=false;list=true;render('#find');break
 case 'single':single=!single;render('[data-op=single]');break
 case 'menu':toggleMenu(el('menu').hidden);break
 case 'check':{
 if(q.busy)return
 q.busy=true;b.disabled=true;b.previousElementSibling.textContent='检测中'
 setTimeout(()=>{q.busy=false;q.stamp=now();if(q===current()&&!list&&!closing&&!box.open&&!login.open){render('[data-op=check]');toast(q.problem||'已检测当前'+types[type])}},500);break
 }
 case 'manage':manage();break
 case 'start':start();break
 case 'detect':trial.path='C:\\Programs\\'+app+'\\'+app+'.exe';setup();break
 case 'endpoint':editEndpoint();break
 case 'saveEndpoint':saveEndpoint();break
 case 'demoToken':{
 const field=el('accessToken')
 field.value=demoTokens[q.hasToken?1:0]
 el('tokenHint').removeAttribute('role')
 el('tokenHint').textContent='仅限演示，请勿输入真实令牌。'
 field.focus()
 break
 }
 case 'revealToken':{
 const field=el('accessToken'),show=field.type==='password'
 field.type=show?'text':'password'
 b.innerHTML=show?hiddenEye:eye
 b.setAttribute('aria-label',show?'隐藏令牌':'显示令牌')
 break
 }
 case 'replaceToken':trial.replaceToken=true;setup();el('accessToken').focus();break
 case 'resumeToken':case 'saveToken':
 if(!validToken())return
 q.hasToken=true
 if(op==='resumeToken'||active(q))return verify()
 finish('已保存示例令牌')
 break
 case 'install':progress();break
 case 'cancel':cancel();break
 case 'login':auth();break
 case 'different':mismatch();break
 case 'approved':verify();break
 case 'verify':verify();break
 case 'repair':modal('恢复连接','<p>'+(q.problem||'当前连接已停用')+'</p><div class="callout">'+({
 '服务未启动':app==='library'?'可以启动本机索引服务。':'请先在本机启动服务，再检测连接。','端口不通':'请检查服务地址和端口。','版本不兼容':'请先在服务端更新版本。','权限不足':'需要在服务端补充只读权限。','未发现工具':'请检查服务的工具声明。','缺少工具权限':'请在服务端确认工具访问范围。','程序路径失效':'请重新指定可用的程序。','未找到程序':'请重新指定可用的程序。'
 }[q.problem]||'请确认当前账号和服务可用，再验证连接。')+'</div>','recover','模拟恢复并验证');break
 case 'recover':if(/登录|认证|身份/.test(q.problem))auth();else if(/程序/.test(q.problem))edit('path');else verify();break
 case 'path':case 'address':case 'dir':edit(op);break
 case 'auto':q.auto=!q.auto;b.setAttribute('aria-checked',String(q.auto));break
 case 'read':toast(q.variant==='empty'?'未返回模型，保留原选择':q.variant==='failed'?'读取失败，保留原选择':'已读取当前连接的模型');break
 case 'version':modal('程序版本','<p>当前版本 '+(type==='local'?'v2.1.0':q.version)+'，请通过原安装渠道更新。</p>');break
 case 'update':modal('更新命令行工具','<p>仅更新 AI Bot 托管的程序。连接器和系统程序保持不变。</p>',q.version==='v0.181.0'?'':'upgrade','更新至 v0.181.0');break
 case 'upgrade':q.version='v0.181.0';finish('已模拟更新');break
 case 'versions':checkVersions(b);break
 case 'pkg':document.querySelector('[data-op=menu]').scrollIntoView({block:'nearest'});toggleMenu(true);checkVersions(el('menu').querySelector('[data-op=versions]'));break
 case 'folder':toast('已模拟打开配置目录');break
 case 'tools':modal('工具列表',active(q)||q.problem==='缺少工具权限'?light(['search','read'].map(t=>step('mcp',t,active(q)?'按 Bot 授权':'缺少工具权限')).join('')):'<p>连接并完成工具发现后可查看。</p>');break
 case 'scope':modal('服务端授权范围','<p>'+title()+' · '+types[type]+'</p>'+light(step('ShieldCheck','读取数据',active(q)?'已授予':q.problem==='权限不足'?'未授予':'待确认')+step('off','修改数据','未请求'))+'<p>服务端只读权限与 Bot 访问权限分别核对。</p>');break
 case 'feature':
 if(q.feature)return modal(q.feature===3?'停用增强？':'最近活动记录','<p>'+(q.feature===1?'请在 Codex 设置 → Hooks 中核对 AI Bot。确认信任后再检查。':q.feature===2?'尚未收到活动。可模拟提交一条任务后检查。':'停用后保留基础连接。'+(type==='desktop'?'移除插件并清除本机活动缓存。':''))+'</p>'+(q.feature!==3?btn('remove','移除插件','link'):''),'advance',['','模拟已信任','模拟收到活动','停用增强'][q.feature])
 if(type==='web')return modal('启用网页版应用增强？','<p>仅允许在当前报销站点寻找入口，需使用 Chrome 控制引擎。提交操作仍需审批，关闭后保留原有表单配置。</p>','advance','启用增强')
 modal('启用最近活动记录？','<p>回看近 10 分钟的任务提交、审批请求和中断记录。</p><div class="guide"><b>'+icons.down+'安装插件</b>'+icons.ChevronRight+'<b>'+icons.tune+'打开 Hooks</b>'+icons.ChevronRight+'<b>'+icons.ShieldCheck+'确认信任</b></div><small>仅本机记录事件类型、时间和会话轮次摘要，不保存正文。</small><details><summary>了解详情 '+icons.ChevronDown+'</summary><p>需要 Node.js，同一 Codex 配置共用插件。移除后清除活动缓存。</p></details>','advance','安装插件');break
 case 'remove':q.feature=0;finish('已模拟移除并清空活动缓存');break
 case 'advance':q.feature=q.feature===3?0:type==='web'?3:q.feature+1;finish('已更新增强设置');break
 }
}
function toggleMenu(open){
 const m=el('menu');if(!m)return
 m.hidden=!open;document.querySelector('[data-op=menu]').setAttribute('aria-expanded',String(open))
 if(open){
  m.style.maxHeight='min(340px,calc(100dvh - 90px))'
  m.querySelector('[data-op="pick-'+type+'"]').focus({preventScroll:true})
  fitMenu()
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-op]')
 if(!e.target.closest('.launch'))toggleMenu(false)
 if(b)run(b.dataset.op,b)
})
document.addEventListener('toggle',e=>{if(e.target.id==='settings'&&e.target.isConnected)current().open=e.target.open},true)
document.addEventListener('input',e=>{if(e.target.id==='find'){filter=e.target.value;grid()}})
document.addEventListener('change',e=>{
 const v=e.target.value,id=e.target.id
 if(id==='cap'){trial.cap=+v;setup();el('cap').focus();return}
 if(id==='sample'){[app,type]=v.split('/');single=false}
 if(id==='scene'){
 if(errors().includes(v)){scene('fault');current().problem=v;current().open=true;if(/登录|认证|身份/.test(v))current().signed=false}
 else if(v==='reuse')reuse()
 else if(scenes[v]||v==='token')scene(v)
 else{
 scene('ready');const q=current();q.variant=v;q.runtime=v
 if(['lost','long'].includes(v))q.model=2;if(v==='lost')q.lost=true
 if(v==='custom'){q.open=true;q.signed=false}
 }
 }
 if(id==='cliModel'){
 const q=current()
 if(q.lost&&+v===2)return
 q.model=+v;if(q.variant==='lost')q.variant=''
 toast('仅用于当前连接后续的新任务')
 }
 if(id)render('#'+id)
})
box.oncancel=e=>{e.preventDefault();cancel()}
document.addEventListener('focusin',e=>{if(!e.target.closest('.launch'))toggleMenu(false)})
document.addEventListener('keydown',e=>{
 if(box.open||login.open||closing||document.querySelector('select:open'))return
 if(e.key==='Escape'){
 if(el('menu')&&!el('menu').hidden){toggleMenu(false);document.querySelector('[data-op=menu]').focus()}
 else document.querySelector(list?'[data-op=close]':'[data-op=back]').click()
 }
 const t=e.target.closest('[role=tab],.menu button')
 if(t&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)){
 e.preventDefault();const ts=[...(t.closest('.menu')||t.parentElement).querySelectorAll('button')],j=ts.indexOf(t),k=e.key==='Home'?0:e.key==='End'?ts.length-1:(j+(/Right|Down/.test(e.key)?1:-1)+ts.length)%ts.length
 if(t.getAttribute('role')==='tab')ts[k].click();else ts[k].focus()
 }
})
function tip(e){
 const b=e.target.closest('[data-full]'),t=el('tip')
 t.hidden=!b||b.dataset.full==='未指定';if(t.hidden)return
 t.textContent=b.dataset.full
 const r=b.getBoundingClientRect()
 t.style.left=Math.max(6,Math.min(r.x,innerWidth-t.offsetWidth-10))+'px'
 t.style.top=Math.max(5,r.top-t.offsetHeight-6)+'px'
}
for(const event of ['mouseover','focusin'])document.addEventListener(event,tip)
for(const event of ['mouseout','focusout','scroll'])document.addEventListener(event,()=>el('tip').hidden=true,true)
function reuse(){scene('detected');current().signed=true;current().variant='reuse'}
function route(){
 if(['','#quick','#both','#missing','#signin'].includes(location.hash)){
  app='codex';type='desktop';scene('ready');current().runtime='live';type='cli';
  if(!location.hash||location.hash==='#quick')reuse()
  else if(location.hash==='#both'){scene('ready');type='desktop'}
  else scene(location.hash==='#missing'?'new':'login')
  render();return
 }
 const hash=location.hash.slice(1),[t,s]=hash.split('-')
 list=t==='apps'
 if(t==='docs'&&apps.docs[1].includes(s)){app=t;type=s}
 if(t==='buddy'){app='buddy';type='desktop';if(s)scene(s)}
 if(types[t]){app={web:'expense',mcp:'expense',api:'stock',local:'docs'}[t]||'codex';type=t;if(s)scene(s)}
 render()
}
route()
function fitMenu(){const menu=el('menu');if(!menu||menu.hidden)return;const bottom=menu.getBoundingClientRect().bottom;if(bottom>innerHeight-10)window.scrollBy(0,Math.ceil(bottom-innerHeight+10))}
window.addEventListener('resize',fitMenu)
window.addEventListener('pageshow',()=>requestAnimationFrame(fitMenu))
if(location.search==='?settings'&&el('settings')){el('settings').open=true;el('settings').scrollIntoView({block:'nearest'})}
if(type==='cli'&&app==='codex'&&['?login=web','?login=device'].includes(location.search))auth(location.search.slice(7))
if(location.search==='?setup'&&(!native()||app==='codex'&&type==='cli')&&!active(current()))start()
if(location.search.includes('preview')&&el('menu')){toggleMenu(true);document.activeElement.blur()}
window.addEventListener('hashchange',()=>location.reload())
