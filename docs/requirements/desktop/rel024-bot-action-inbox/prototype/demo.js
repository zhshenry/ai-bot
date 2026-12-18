const $ = selector => document.querySelector(selector)
const body = document.body
const bots = [
  ['AI Bot','blue'], ['母鸡BOT','violet'], ['仓库看守鸡','mint'], ['打卡鸡','orange'],
  ['CODEX监管员','cyan'], ['QQ遥控鸡','pink']
]
const log = [
  [0,'已读','上周用量报告','昨天 18:00'], [2,'已允许','读取项目变更记录','昨天 16:20'],
  [3,'已回答','工作日提醒时间','昨天 08:30'], [4,'已读','测试结果汇总','周二 17:10'],
  [2,'已拒绝','更新远端分支','周二 16:40'], [0,'已读','每日工作摘要','周二 09:00']
]
const tasks = {
  approval: {id:2, title:'允许提交 3 个文件吗？', time:'2 分钟前', desc:'ai_bot · dev · 仅本地提交', action:'查看请求', icon:'ShieldCheck'},
  question: {id:3, title:'明天的打卡提醒改到几点？', time:'5 分钟前', action:'回答', icon:'MessageSquare'},
  report: {id:0, title:'本周用量报告已生成', time:'12 分钟前', desc:'共使用 128 万 Token，比上周少 16%', action:'查看报告'}
}
const pending = new Set(['approval','question'])
const titles = {approval:'授权请求', question:'回答问题', report:'用量报告'}
const drafts = {}
let current = 1, page = 'list', unread = true, historyOpen = false, choice = '', note = '', chatUnread = true
const icon = key => window.inboxIcons[key]
const flex = '<span class="spacer"></span>'
const dot = '<span class="dot" aria-label="未读"></span>'
const muted = text => `<span class="muted">${text}</span>`
const ctl = (key,label,name,cls='round') => `<button class="${cls}" data-action="${key}" title="${label}" aria-label="${label}">${icon(name)}</button>`
const act = (key,label,cls='pill') => `<button class="${cls}" data-action="${key}">${label}</button>`
const who = id => bots[id][0]
const safe = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let seq = 0
function avatar(id,size=36) {
  const c = window.inboxColors.find(color=>color.id===bots[id][1])
  const fill = 'bot'+(++seq)
  return `<svg class="avatar" style="--size:${size}px" viewBox="7 7 86 86" aria-hidden="true">
    <defs><radialGradient id="${fill}" gradientUnits="userSpaceOnUse" cx="40" cy="34" r="66" fx="33" fy="25">
    <stop stop-color="${c.hi}"/><stop offset=".48" stop-color="${c.base}"/><stop offset="1" stop-color="${c.lo}"/></radialGradient></defs>
    <circle cx="50" cy="50" r="43" fill="url(#${fill})"/><circle cx="50" cy="50" r="27" fill="${c.soft}" stroke="${c.lo}" stroke-opacity=".22" stroke-width="1.5"/>
    <ellipse cx="26" cy="28" rx="9" ry="5" transform="rotate(-42 26 28)" fill="white" opacity=".42"/>
    ${[41,59].map(x=>`<rect x="${x-4.5}" y="41" width="9" height="18" rx="4.5" fill="${c.deep}"/><circle cx="${x+1.5}" cy="45" r="1.8" fill="white" opacity=".85"/>`).join('')}
  </svg>`
}
function roster() {
  const row = id => {
    const task = [...pending].find(k=>tasks[k].id===id)
    return `<button class="bot ${id===current?'selected':''}" data-bot="${id}">${avatar(id)}<span>${who(id)}
    ${task?`<small>${id===2?'等待授权':'等待回答'}</small>`:''}</span>${flex}
    ${task?'<span class="dot wait"></span>':id===5&&chatUnread?dot:''}</button>`
  }
  $('#roster').innerHTML = `<div class="pins">${[0,1].map(id=>`<button class="pin ${id===current?'selected':''}" data-bot="${id}">${avatar(id,52)}${id===0?`<span class="crown">${icon('Crown')}</span>`:''}${who(id)}</button>`).join('')}</div>
    <div class="label">开发团队</div>${row(2)}${row(4)}<div class="label">日常助手</div>${row(3)}${row(5)}`
  const badge = pending.size ? `<span class="count">${pending.size}</span>` : unread ? dot : ''
  $('#foot').innerHTML = act('open',`<span>${icon('Inbox')}</span>待办${flex}${badge}`,'bot tray '+(body.classList.contains('closed')?'':'selected'))
  $('#quick').innerHTML = icon('Inbox')+badge
}
function chat() {
  $('#current').innerHTML = avatar(current,30)+who(current)
  const reply = content => `<div class="reply">${avatar(current,32)}<div><strong>${who(current)}</strong>${content}<div class="actions">${['Copy','ThumbsUp','ThumbsDown','Ellipsis'].map(icon).join('')}</div></div></div>`
  const sample = ['本周的用量报告已经整理好了。','', '已检查侧栏未读提示的修改，涉及 3 个文件。','明天的打卡提醒可以单独调整。','今天的自动化测试已经结束。','刚收到一条新消息，周五的例会改到下午三点。']
  $('#conversation').innerHTML = `<div class="transcript"><div class="day">今天 14:32</div>${current===1?`
    <div class="bubble">帮我整理一下今天的开发进展。</div>
    ${reply('<p>今天主要改了侧栏的未读提示。</p><ul><li>有新消息时，Bot 留在原来的分组和位置。</li><li>折叠分组后，组名旁仍会显示未读提示。</li><li>打开对应聊天，读完消息后蓝点消失。</li></ul><p>仓库看守鸡已经整理好这次修改，等你确认后就可以提交。</p>')}
    <div class="bubble">先只提交到本地，别推送。</div>
    ${reply('<p>好的，只提交到本地的 dev 分支。你可以在待办里核对这 3 个文件。</p>')}`:reply('<p>'+sample[current]+'</p>')}</div>`
  $('#draft').value = drafts[current] || ''
  $('#draft').placeholder = '发消息给 '+who(current)
}
function item(key) {
  const t = tasks[key]
  return act(key,`${avatar(t.id)}<span class="copy"><span class="meta">${who(t.id)}${flex}<time>${t.time}</time>${key==='report'?dot:''}</span>
    <span class="subject">${t.title}</span>${t.desc?`<span class="sub">${t.desc}</span>`:''}
    ${t.icon?`<span class="pill">${icon(t.icon)}${t.action}</span>`:`<span class="link">${t.action}</span>`}</span>`,'item')
}
function list() {
  const requests = pending.size ? `<div class="group">需要你处理 <span>${pending.size}</span></div>${[...pending].map(item).join('')}` :
    `<div class="empty">${icon('CircleCheck')}${unread?'暂无需要你处理的事项':'待办已清空'}<span class="sub">${unread?'还有 1 条任务通知未读':'有新的请求时，会在这里提醒你。'}</span></div>`
  const news = unread?`<div class="block"><div class="group">任务通知 <span>1</span>${flex}${act('read','全部已读','link')}</div>${item('report')}</div>`:''
  return requests+news+`<div class="block"><button class="history" data-action="history" aria-expanded="${historyOpen}">${icon('CircleCheck')} 已处理 ${muted(log.length)}${flex}${icon(historyOpen?'ChevronUp':'ChevronDown')}</button>
  ${historyOpen?log.map(([id,result,title,time,key])=>`<div class="record"><div class="meta">${avatar(id,22)}${who(id)}${flex}<time>${time}</time></div><span class="sub">${safe(result)} · ${title}</span>${key==='report'?act('report','查看报告','link'):''}</div>`).join(''):''}</div>`
}
const times = ['08:30','09:00','09:30']
function detail() {
  const t = tasks[page]
  if(page==='approval') return `<div class="ask approval" role="group" aria-label="${t.title}">
    <h1>${icon('Shield')}${t.title}</h1>
    <div class="person">${avatar(t.id,28)}<div><b>${who(t.id)}</b>仅限本次请求</div></div>
    <section>${muted('本次用途')}保存侧栏未读提示的修改。</section>
    <section>${muted('权限范围')}仅提交到 ai_bot 的本地 dev 分支，不会推送到远端。</section>
    <section class="files">${muted('涉及 3 个文件')}src/components/Sidebar.tsx<br>src/hooks/useInbox.ts<br>src/types/inbox.ts</section>
    <div class="decision">${act('cancel','取消本轮','minor')}${act('reject','拒绝','secondary')}${act('allow','允许一次','primary')}</div>
  </div>`
  if(page==='question') return `<div class="ask" data-answer-card="question" data-answer-fit style="--bot-button:var(--orange-button);--bot-button-ink:var(--orange-ink)">
    <div class="person">${avatar(t.id,16)}${who(t.id)}</div>
    <h1 id="question">${t.title}</h1>
    <div data-answer-body>
      <div class="answer-choices" role="radiogroup" aria-labelledby="question">${times.map((time,i)=>`
        <button class="answer-choice" role="radio" aria-checked="${choice===time}" data-time="${time}">
          <span class="answer-letter" aria-hidden="true" ${choice===time?'data-selected':''}>${'ABC'[i]}</span>
          ${time}<kbd aria-hidden="true">${i+1}</kbd>
        </button>`).join('')}
      </div>
      <textarea id="note" class="answer-text-input answer-textarea" maxlength="2000" aria-label="添加笔记" placeholder="添加笔记" rows="1">${safe(note)}</textarea>
    </div>
    <div data-answer-footer class="decision">${act('skip','跳过','secondary')}
      <button class="primary" data-action="submit" ${choice||note.trim()?'':'disabled'}>完成</button>
    </div>
  </div>`
  return `<div class="person">${avatar(t.id,40)}${who(t.id)}</div><h1>${t.title}</h1><p class="desc">12 月 14 日至 17 日，累计使用 128 万 Token，比上周同期少 16%。</p><div class="box">${[['输入','46'],['缓存读取','64'],['输出','18']].map(([name,num])=>`<div class="fact">${muted(name)}${flex}${num} 万</div>`).join('')}</div>`
}
function panel() {
  const listMode = page==='list'
  const wide = body.classList.contains('wide')
  const heading = listMode ? icon('Inbox')+'待办 '+(pending.size?muted(pending.size):'') : ctl('back','返回列表','ArrowLeft','back')+titles[page]
  $('aside').innerHTML=`<div class="bar">${heading}${flex}${ctl('wide',wide?'缩窄':'加宽',wide?'Minimize2':'Maximize2')}${ctl('close','关闭待办','X')}</div>
    <div class="scroll">${listMode?list():detail()}</div>`
}
let timer
function toast(text) {
  clearTimeout(timer)
  $('#status').textContent = text
  timer = setTimeout(()=>$('#status').textContent='',1800)
}
function finish(key,result) {
  const t = tasks[key]
  log.unshift([t.id,result,t.title,'刚刚',key])
  if(key==='report') unread=false
  else pending.delete(key)
}
function sync() {
  const mobile = matchMedia('(max-width:720px)').matches
  const overlay = mobile && !body.classList.contains('closed')
  const rail = body.classList.contains('reveal')
  $('main').inert = overlay || rail
  $('nav').inert = overlay && !rail
  $('aside').inert = rail
}
function closePanel() {
  body.classList.add('closed')
  page='list'
  sync()
  roster()
  $('#quick').focus()
}
function go(next) {
  page=next
  panel()
  roster()
  sync()
  $('aside button').focus({preventScroll:true})
}
document.addEventListener('input',e=>{
  if(e.target.id==='note') {
    note=e.target.value
    $('[data-action="submit"]').disabled=!choice && !note.trim()
  }
  if(e.target.id==='draft') drafts[current]=e.target.value
})
document.addEventListener('click',e=>{
  const button=e.target.closest('button')
  if(!button) return
  const {action,bot,time}=button.dataset
  if(bot!==undefined){
    current=Number(bot)
    if(current===5) chatUnread=false
    body.classList.remove('reveal')
    sync()
    chat()
    roster()
    return
  }
  if(time) {
    choice=choice===time?'':time
    for(const option of document.querySelectorAll('[data-time]')){
      const selected=option.dataset.time===choice
      option.setAttribute('aria-checked',String(selected))
      option.querySelector('.answer-letter').toggleAttribute('data-selected',selected)
    }
    $('[data-action="submit"]').disabled=!choice && !note.trim()
    button.focus()
    return
  }
  if(action==='reset') return location.reload()
  if(action==='theme') {
    const root=document.documentElement
    root.dataset.skin=root.dataset.skin==='daylight'?'midnight':'daylight'
    document.querySelectorAll('[data-action="theme"]').forEach(b=>b.innerHTML=icon(root.dataset.skin==='midnight'?'Sun':'Moon'))
    return
  }
  if(action==='rail'||(action==='dismiss'&&body.classList.contains('reveal'))){
    body.classList.toggle(matchMedia('(max-width:970px)').matches?'reveal':'collapsed')
    sync()
    return
  }
  if(action==='close'||action==='dismiss') return closePanel()
  if(action==='open') {
    body.classList.remove('closed','reveal')
    return go('list')
  }
  if(action==='wide'){
    body.classList.toggle('wide')
    const scroll=$('.scroll').scrollTop
    panel()
    $('.scroll').scrollTop=scroll
    $('[data-action="wide"]').focus()
    return
  }
  if(action==='history'){
    const scroll=$('.scroll').scrollTop
    historyOpen=!historyOpen
    panel()
    $('.scroll').scrollTop=scroll
    $('.history').focus({preventScroll:true})
    return
  }
  if(action==='read'||action==='report'){
    if(unread) finish('report','已读')
    if(action==='read') toast('任务通知已读')
    return go(action==='report'?'report':'list')
  }
  if(action==='back') return go('list')
  if(pending.has(action)) return go(action)
  const result={allow:'已允许一次',cancel:'已取消本轮',reject:'已拒绝',skip:'已跳过',submit:'已回答 '+[choice,note.trim()].filter(Boolean).join(' · ')}[action]
  if(result && pending.has(page)){
    finish(page,result)
    toast(action==='submit'?('已回答 '+choice).trim():result)
    go('list')
  }
})
document.addEventListener('keydown',e=>{
  if(page==='question'&&!e.isComposing&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.target.closest('textarea,input,[contenteditable]')&&/^[123]$/.test(e.key)){
    e.preventDefault()
    $('[data-time="'+times[Number(e.key)-1]+'"]').click()
    return
  }
  if(e.key!=='Escape') return
  if(body.classList.contains('reveal')) {body.classList.remove('reveal'); sync()}
  else if(page!=='list') go('list')
  else if(!body.classList.contains('closed')) closePanel()
})
window.addEventListener('resize',()=>{
  if(innerWidth>970) body.classList.remove('reveal')
  sync()
})
document.querySelectorAll('[data-icon]').forEach(el=>{
  el.innerHTML=icon(el.dataset.icon)
  if(el.title) el.setAttribute('aria-label',el.title)
})
roster()
chat()
panel()
sync()
