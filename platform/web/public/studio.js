(()=>{
const root=document.querySelector('#studio')
let generation=0,data,page='Overview',filter='',busy=false
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const date=s=>new Date(s+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})
const paths={
Overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
Approvals:'M12 2l9 4v6q0 6-9 10-9-4-9-10V6z M8 12l3 3 5-6',
Tasks:'M4 4h16v16H4z M8 12l3 3 5-6',
Calendar:'M3 5h18v16H3z M3 10h18M8 3v4M16 3v4',
Clients:'M3 7h18v14H3z M9 7V3h6v4M3 13h18',
Team:'M15 21v-2a6 6 0 0 0-12 0v2M9 3a4 4 0 1 0 .01 0M16 4q6 3 0 7M18 14q4 1 3 7',
Activity:'M3 12h5l3-8 4 16 3-8h3'}
const icon=k=>`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[k]}"/></svg>`
const logo='<strong><i>↗</i>AgencyFlow <small>AI</small></strong>'
function login(){
 root.innerHTML=`<section class="login"><form>${logo}<h1>Open your workspace</h1><label>Access key<input type=password required autocomplete=off></label><p role=alert></p><button class=primary>Continue →</button></form></section>`
 root.querySelector('form').onsubmit=async e=>{
 e.preventDefault()
 if(busy)return
 busy=true
 const input=e.target.querySelector('input')
 try{
 const pending=api({},'/api/login',{'X-Access-Key':input.value.trim()})
 input.value=''
 await pending
 await refresh()
 }catch(err){root.querySelector('[role=alert]').textContent=err.message}
 finally{busy=false}}
}
function reset(){
 generation++;data=null;page='Overview';filter='';login()
}
async function api(body,path='/api/action',extra={}){
 const active=generation
 const res=await fetch(body?path:'/api/workspace',{method:body?'POST':'GET',
 headers:{'X-AgencyFlow':'dashboard','Content-Type':'application/json',...extra},
 credentials:'same-origin',body:JSON.stringify(body),cache:'no-store'})
 if(res.status===401&&active===generation&&path!=='/api/login')reset()
 const json=await res.json()
 if(!res.ok)throw Error(json.error||'Request failed')
 return json
}
async function refresh(){
 const active=generation
 const result=await api()
 if(active===generation){data=result;render()}
}
const lookup=(list,id)=>data[list].find(x=>x.id===id)?.name||'—'
const late=t=>t.stage!=='Ready'&&t.due<data.today
const badge=t=>`<span class="pill ${t.stage}">${t.stage}</span>`
const btn=(action,label=action,cls='')=>`<button class="${cls}" data-act="${esc(action)}">${esc(label)}</button>`
const initials=s=>esc(s.split(' ').map(w=>w[0]).join('').slice(0,2))
function rows(tasks){
return tasks.map(t=>`<button class="row" data-id="${esc(t.id)}"><b class="avatar c${data.clients.findIndex(c=>c.id===t.client)%4}">${initials(lookup('clients',t.client))}</b><div><b>${esc(t.title)}</b><small>${esc(lookup('clients',t.client))}</small></div><span class="owner">${esc(lookup('employees',t.owner))}</span><span class="${late(t)?'red':''}">${t.due===data.today?'Today':date(t.due)}</span>${badge(t)}<em>›</em></button>`).join('')||'<article>Nothing here yet.</article>'
}
function render(){
 const {tasks,clients,employees,events,name,actor,role}=data
 const queue=tasks.filter(t=>['Internal','Client'].includes(t.stage))
 const home=page==='Overview',people=['Clients','Team'].includes(page)
 const add=page==='Clients'?'Add client':page==='Team'?'Add employee':'Create task'
 const metrics=[['Internal review',queue.filter(t=>t.stage==='Internal').length,'Approvals'],['With clients',queue.filter(t=>t.stage==='Client').length,'Clients'],['Overdue',tasks.filter(late).length,'Activity'],['Ready to publish',tasks.filter(t=>t.stage==='Ready').length,'Calendar']]
 let content=''
 if(home)content=`<section class="hero"><svg viewBox="0 0 400 180" preserveAspectRatio="none">${Array.from({length:29},(_,i)=>`<path d="M0 ${150+i*3} C140 ${170-i*6} 210 ${-130+i*10} 410 ${88+i*3}" stroke="white" fill="none" opacity=".45"/>`).join('')}</svg><label>✧ &nbsp; DAILY BRIEF</label><h1>${metrics[0][1]} awaiting your approval</h1><p>${metrics[2][1]} past deadline · ${metrics[1][1]} awaiting client feedback</p>${btn('Approvals','Review queue →')}</section><section class="metrics">${metrics.map(([title,num,k],i)=>`<article><i class="c${i}">${icon(k)}</i>${title}<h1>${num}</h1></article>`).join('')}</section>`
 if(people)content=`<section class="cards">${(page==='Clients'?clients:employees).map(x=>`<article><b>${esc(x.name)}</b><p>${esc(x.details)}</p><small>ID · ${esc(x.id)}</small></article>`).join('')}</section>`
 else if(page==='Activity')content=events.map(e=>`<article><small>${esc(e.actor)} · ${new Date(e.created).toLocaleString()}</small><b>${esc(e.action)} · ${esc(e.subject)}</b><p>${esc(e.note)}</p></article>`).join('')
 else if(page==='Calendar')content=(role==='manager'?btn('Plan month','✧ Plan month · simulated'):'')+tasks.map(t=>`<article><h3>Publish · ${date(t.publish)} · ${t.publish.slice(0,4)}</h3>${rows([t])}</article>`).join('')
 else {
 let list=home||page==='Approvals'?queue:tasks
 content+=`<article class="table"><header><h3>${home?'Approval queue':page} (${list.length})</h3>${home?btn('Approvals','View all →'):`<select aria-label="Filter by stage"><option value="">All stages</option>${[...new Set(list.map(t=>t.stage))].map(s=>`<option ${s===filter?'selected':''}>${esc(s)}</option>`).join('')}</select>`}</header><div class="row labels"><div></div><div>Content / Client</div><span class=owner>Assigned to</span><span>Due</span><span>Stage</span></div>${rows(home?list.slice(0,4):list.filter(t=>!filter||t.stage===filter))}</article>`
 }
 root.innerHTML=`<aside>${logo}<small>${esc(name)}</small><nav>${Object.keys(paths).map(p=>`<button data-act="${p}" class="${page===p?'active':''}">${icon(p)}${p}${p==='Approvals'?`<small>${queue.length}</small>`:''}</button>`).join('')}</nav><footer>${esc(actor)}<small>${esc(role)}</small>${btn('Sign out')}</footer></aside><div class="main"><header><h2>${page}</h2><div>${btn('Refresh','↻ Refresh')}${role==='manager'?btn(add,'＋ '+add,'primary'):''}${btn('Sign out','Exit','mobile')}</div></header><p role=alert></p>${content}<small class="foot">Manual workflow · No connected channels</small></div><dialog></dialog>`
 const select=root.querySelector('select')
 if(select)select.onchange=()=>{filter=select.value;render()}
}
function modal(action,t,draft){
 const dialog=root.querySelector('dialog')
 const field=(label,k,type='text')=>`<label>${label}<input name="${k}" type="${type}" maxlength=2000 required></label>`
 const select=(label,list,k)=>`<label>${label}<select required name="${k}"><option value="">Choose…</option>${data[list].map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>`
 const submit=(s,cls='primary')=>`<button class="${cls}" value="${s}">${s}</button>`
 const manager=data.role==='manager'
 let body
 if(action==='Plan month')body='<p>Simulated planner · Four template drafts. Select one to review and assign.</p>'+select('Client','clients','client')+field('Month','month','month')+field('Festival or seasonal theme','occasion')+submit('Preview')+'<div id="drafts"></div>'
 else if(!t)body=(action==='Create task'?field('Title','title')+select('Client','clients','client')+select('Assignee','employees','owner')+field('Publication date · due seven days earlier','publish','date')+ '<label>Creative brief<textarea name=brief maxlength=2000 required></textarea></label>':field('Name','name')+field(action==='Add client'?'Brand guidelines':'Role','details'))+submit(action)
 else {
 const edit=['Production','Revision'].includes(t.stage)&&(manager||data.employee===t.owner)
 body=`${badge(t)}<p>${esc(lookup('clients',t.client))} · ${esc(lookup('employees',t.owner))}</p><p>Due ${esc(t.due)} · Publish ${esc(t.publish)}</p><label>Brief / deliverable<textarea name="brief" maxlength=2000 ${edit?'required':'readonly'}>${esc(t.brief)}</textarea></label>`
 const last=t.feedback
 if(last)body+='<p>Last revision · '+esc(last)+'</p>'
 if(edit&&(manager||data.employee===t.owner))body+=submit('Submit')
 else if(manager&&t.stage!=='Ready')body+='<label>Revision reason or client approval evidence<textarea maxlength=2000 name="note"></textarea></label>'+submit('Request revision','')+submit(t.stage==='Client'?'Record client approval':'Approve')+'<small>Records the decision locally. No message will be sent.</small>'
 }
 dialog.innerHTML=`<form><header><h2>${esc(t?.title||action)}</h2><button type=button data-act="Close">✕</button></header>${body}<p role=alert></p></form>`
 if(draft){
 const fields=dialog.querySelector('form').elements
 for(const k of ['title','client','publish','brief'])fields.namedItem(k).value=draft[k]
 }
 const requestId=crypto.randomUUID()
 dialog.querySelector('form').onsubmit=async e=>{
 e.preventDefault();if(busy)return
 busy=true
 try{
 if(action==='Plan month'){
 const params=Object.fromEntries(new FormData(e.target))
 const posts=await api(params,'/api/preview')
 const list=dialog.querySelector('#drafts')
 list.replaceChildren()
 for(const post of posts){
 const b=document.createElement('button')
 b.type='button';b.textContent=post.publish+' · '+post.title
 b.onclick=()=>modal('Create task',null,{...post,client:params.client})
 list.append(b)
 }
 return
 }
 await api({...Object.fromEntries(new FormData(e.target)),request_id:requestId,action:e.submitter.value,id:t?.id,version:t?.version})
 dialog.close();filter='';await refresh().catch(()=>root.querySelector('[role=alert]').textContent='Saved. Refresh to see changes.')
 }catch(err){dialog.querySelector('[role=alert]').textContent=err.message}
 finally{busy=false}
 }
 dialog.showModal()
}
root.onclick=async e=>{
 const b=e.target.closest('button')
 if(!b||busy)return
 const a=b.dataset.act
 if(b.dataset.id)return modal('',data.tasks.find(t=>t.id===b.dataset.id))
 if(!a)return
 if(a==='Close')return root.querySelector('dialog').close()
 if(a==='Sign out'){
 busy=true
 try{await api({},'/api/logout');reset()}
 catch{root.querySelector('[role=alert]').textContent='Sign out failed. Please retry.'}
 finally{busy=false}
 return
 }
 if(a==='Refresh'){try{await refresh()}catch(err){root.querySelector('[role=alert]').textContent=err.message}return}
 if(Object.hasOwn(paths,a)){page=a;filter='';return render()}
 modal(a)
}
root.textContent='Opening workspace…'
refresh().catch(err=>{
 if(!root.querySelector('form')){
 login()
 root.querySelector('[role=alert]').textContent=err.message
 }
})
})()
