import { esc,state,conn,canEdit,getSupabaseConfig,today,toast } from './core.js?v=20261204_hub1';
import { openDrawer,closeDrawer,attachmentPanelHtml,createAttachmentManager } from './views-core.js?v=20261204_hub1';
import { PERMITS } from './data/permit-types.js?v=20261204_hub1';

async function request(cmd){
  if(conn.mode!=='supabase')throw Error('공동 계정으로 로그인해 주세요.');
  const {data}=await conn.client.auth.getSession();
  if(!data.session)throw Error('다시 로그인해 주세요.');
  const res=await fetch('https://daiso-shms-field.sky5224122.workers.dev/',{method:'POST',
    headers:{Authorization:'Bearer '+data.session.access_token,apikey:getSupabaseConfig().anonKey,'Content-Type':'application/json'},
    body:JSON.stringify(cmd)});
  const value=await res.json();if(!res.ok)throw Error(value.error||'요청 처리 실패');return value;
}
const input=(key,label,type='text')=>`<label class="fld">${label}<input class="inp" name="${key}" type="${type}" ${type==='number'?'min="0" step="1"':''}></label>`;
const localTime=s=>new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
function editor(kind,half,refresh){
  const id=crypto.randomUUID(), tbm=kind==='tbm',metrics=kind==='metrics';let manager;
  openDrawer({code:'현장 실행',title:metrics?'사업장 기준 실적 등록':tbm?'작업 전 안전회의 작성':'작업허가 신청',
    body:input('site','사업장명')+(metrics?input('plan','반기 시설점검 계획 건수','number')+input('risk','반기 위험성평가 실시 건수','number')+input('since','무재해 기산일 (확인된 경우)','date'):
      input('title',tbm?'회의 주제':'작업명')+`<label class="fld">${tbm?'위험요인 · 전달사항':'작업 범위 · 위험요인 · 안전조치'}<textarea class="inp" name="detail"></textarea></label>`+
      (tbm?input('attendees','참석자 로그인 아이디 (쉼표로 구분)'):`<label class="fld">작업 유형<select name="type" class="inp">${Object.keys(PERMITS).map(t=>`<option>${esc(t)}</option>`).join('')}</select></label><div id="permitChecks"></div>`)+attachmentPanelHtml([],true,{hint:'회의 사진 또는 작업계획서를 첨부하세요.'})),
    onOpen(root){
      const siteInput=root.querySelector('[name=site]');if(siteInput&&!siteInput.value)siteInput.value='세종물류센터';
      if(!metrics)manager=createAttachmentManager(root,{editable:true,itemId:kind+':'+id,half});
      const select=root.querySelector('[name=type]');if(select){const render=()=>{root.querySelector('#permitChecks').innerHTML=PERMITS[select.value].map(x=>`<label class="fld"><span><input type="checkbox" value="${esc(x)}"> ${esc(x)}</span></label>`).join('');};select.onchange=render;render();}
    },
    async onSave(root){try{
      const get=k=>root.querySelector('[name='+k+']')?.value.trim()||'';
      const cmd={action:'create',id,kind,half,site:get('site')};
      if(!cmd.site)throw Error('사업장명을 입력하세요.');
      if(metrics){
        if(!get('plan')||!get('risk'))throw Error('계획과 실시 건수를 입력하세요. 0건도 입력할 수 있습니다.');
        Object.assign(cmd,{plan:Number(get('plan')),risk:Number(get('risk')),since:get('since')});
      }else{
        Object.assign(cmd,{title:get('title'),detail:get('detail'),attendees:get('attendees'),type:get('type'),checked:[...root.querySelectorAll('#permitChecks input:checked')].map(x=>x.value)});
        if(!cmd.title||!cmd.detail||(tbm&&!cmd.attendees))throw Error('제목과 내용, 회의 참석자를 확인하세요.');
        if(!tbm && cmd.checked.length!==PERMITS[cmd.type].length)throw Error('작업 전 확인 항목을 모두 점검하세요.');
        cmd.attachments=await manager.storePending();
      }
      await request(cmd);closeDrawer();await refresh();toast('서버에 등록했습니다.');
    }catch(e){toast(e.message,'bad');}}
  });
}
function pendingActions(row){
  const me=state.user;
  return row.kind==='tbm'?(row.attendees.includes(me.loginId)&&!row.signatures.some(x=>x.id===me.id)?[['sign','참석 내용 확인 후 전자서명']]:[]):
    row.status==='신청'&&row.owner!==me.id&&['master','head','guest'].includes(me.role)?[['approve','승인'],['reject','반려']]:
    row.status==='승인'&&row.owner===me.id?[['finish','작업 완료 확인']]:[];
}
function detail(row,half,refresh){
  const tbm=row.kind==='tbm', actions=pendingActions(row);
  openDrawer({code:row.site+' · '+row.status,title:row.title,body:`<p>작성 ${esc(row.ownerLogin)} · ${esc(localTime(row.created))}</p><p style="white-space:pre-wrap">${esc(row.detail)}</p>`+
    (tbm?`<h3>참석자 서명</h3>${row.attendees.map(a=>{const s=row.signatures.find(x=>x.login===a);return `<p>${esc(a)} · ${s?esc(localTime(s.time))+' 서명':'미서명'}</p>`;}).join('')}`:
    `<h3>${esc(row.type)} 확인 항목</h3>${row.checks.map(x=>`<p>✓ ${esc(x)}</p>`).join('')}${row.history.map(x=>`<p>${esc(x.status)} · ${esc(x.login)} · ${esc(localTime(x.time))}<br>${esc(x.note)}</p>`).join('')}`)+
    attachmentPanelHtml(row.attachments||[],false)+
    (actions.length&&!tbm?'<label class="fld">결정 사유 또는 완료 확인 내용<textarea class="inp" name="note"></textarea></label>':'')+
    actions.map(([key,label])=>`<button class="btn primary" data-decision="${key}">${label}</button>`).join('')+' <button class="btn" id="fieldPrint">기록 인쇄</button>',
    onOpen(root){
      createAttachmentManager(root,{attachments:row.attachments||[],editable:false});
      root.querySelector('#fieldPrint').onclick=()=>{
        const w=window.open('','_blank');if(!w){toast('인쇄창 열기를 허용하세요.','bad');return;}
        w.opener=null;const content=root.cloneNode(true);content.querySelectorAll('button,label.fld').forEach(x=>x.remove());
        w.document.title=row.title;const h=w.document.createElement('h1');h.textContent=row.title;w.document.body.append(h,w.document.createTextNode(row.site+' · '+row.status),content);w.print();
      };
      root.querySelectorAll('[data-decision]').forEach(button=>button.onclick=async()=>{
        const action=button.dataset.decision,note=root.querySelector('[name=note]')?.value.trim();
        if(action!=='sign'&&!note){toast('결정 또는 완료 확인 내용을 입력하세요.','bad');return;}
        if(!window.confirm(button.textContent+' 처리하시겠습니까?'))return;
        button.disabled=true;try{await request({half,id:row.id,action,note,consent:action==='sign'});closeDrawer();await refresh();toast('처리했습니다.');}
        catch(e){toast(e.message,'bad');}finally{button.disabled=false;}
      });
    }
  });
}
function stats(rows,half){
  const sites=new Map();
  function site(name){if(!sites.has(name))sites.set(name,{count:0,open:0,tbm:0,permits:0,unsigned:0,awaiting:0,unfinished:0});return sites.get(name);}
  for(const r of state.inspections.filter(r=>r.half===half&&r.kind==='시설점검')){
    const s=site(r.scope);s.count++;if(r.action_needed==='Y'&&!state.capa.some(c=>c.id==='facility-'+r.id&&c.status==='closed'))s.open++;
  }
  for(const r of rows){
    const s=site(r.site);
    if(r.kind==='metrics')s.metrics=r;
    else if(r.kind==='tbm'){s.tbm++;s.unsigned+=r.attendees.filter(a=>!r.signatures.some(x=>x.login===a)).length;}
    else{s.permits++;if(r.status==='신청')s.awaiting++;if(r.status==='승인')s.unfinished++;}
  }
  return '<div class="tbl-wrap"><table class="tbl"><thead><tr>'+['사업장','시설점검 실적 / 계획','계획 대비','미종결 미흡점검','안전회의','작업허가','위험성평가','무재해 경과일','우선 확인'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+
    [...sites].map(([name,s])=>{const m=s.metrics;return '<tr>'+[name,s.count+' / '+(m?.plan??'미입력'),m?.plan?Math.round(s.count/m.plan*100)+'%':'—',s.open,s.tbm+'건 · 미서명 '+s.unsigned+'건',s.permits+'건 · 결재 대기 '+s.awaiting+'건 · 완료 확인 대기 '+s.unfinished+'건',m?.risk??'미입력',m?.since?Math.floor((Date.parse(today())-Date.parse(m.since))/86400000)+'일':'미입력',s.open?'개선조치 종결 확인':!m?'계획·실적 등록':s.count<m.plan?'잔여 시설점검 실시':'점검 증빙 확인'].map(x=>'<td>'+esc(String(x))+'</td>').join('')+'</tr>';}).join('')+'</tbody></table></div>';
}
export async function showFieldWork(root,key){
  const half=state.half,kind=key==='permits'?'permit':key==='tbm'?'tbm':'metrics';
  let mineOnly=false;
  async function refresh(){
    root.textContent='공동 기록을 불러오는 중입니다…';
    try{
      const rows=[];let cursor=null;do{const page=await request({half,action:'list',cursor});rows.push(...page.rows);cursor=page.cursor;}while(cursor);
      rows.sort((a,b)=>a.created.localeCompare(b.created));
      const list=rows.filter(r=>r.kind===kind).reverse();
      root.innerHTML='<div class="toolbar">'+(canEdit()?'<button class="btn primary" id="fieldNew">'+({permit:'작업허가 신청',tbm:'안전회의 작성',metrics:'계획·기준 실적 등록'}[kind])+'</button>':'')+'<button class="btn" id="fieldRefresh">새로고침</button></div>'+
        (kind==='metrics'?stats(rows,half):'<label><input type="checkbox" id="pendingOnly"> 내가 처리할 기록만 보기 ('+list.filter(r=>pendingActions(r).length).length+'건)</label><div id="fieldList"></div>');
      if(kind!=='metrics'){
        const filter=root.querySelector('#pendingOnly'),target=root.querySelector('#fieldList');
        const draw=()=>{
          const visible=mineOnly?list.filter(r=>pendingActions(r).length):list;
          target.innerHTML=visible.map(r=>`<button class="law-row" data-field="${esc(r.id)}"><span>${esc(r.site)}</span><strong>${esc(r.title)}</strong><span>${esc(r.status)}</span><small>${esc(localTime(r.created))}</small></button>`).join('')||
            (mineOnly?'<p>내가 처리할 기록이 없습니다.</p>':'<p>이 반기에 등록된 기록이 없습니다.</p>');
        };
        filter.checked=mineOnly;filter.onchange=()=>{mineOnly=filter.checked;draw();};
        target.onclick=e=>{const b=e.target.closest('[data-field]');if(b)detail(list.find(r=>r.id===b.dataset.field),half,refresh);};draw();
      }
      root.querySelector('#fieldNew')?.addEventListener('click',()=>editor(kind,half,refresh));
      root.querySelector('#fieldRefresh').onclick=refresh;
      if(kind==='metrics'){
        const backup=document.createElement('button');backup.className='btn';backup.textContent='반기 현장기록 내려받기';
        backup.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({half,records:rows},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='GPT_현장기록_'+half+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
        root.querySelector('.toolbar').append(backup);
      }
    }catch(e){root.innerHTML='<p>'+esc(e.message)+'</p><button class="btn">다시 조회</button>';root.querySelector('button').onclick=refresh;}
  }
  await refresh();
}
