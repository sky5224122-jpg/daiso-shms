// 기존 공동 저장·변경 이력·백업에 포함되는 센터별 업무 대장.
export const categories={expense:'센터:안전비용',resource:'센터:업무위치'};
const types={expense:['시설 개선','보호구','교육·훈련','검사·측정','기타'],resource:['위험성평가','도급안전관리','기타 외부 업무']};
const period=d=>d.slice(0,4)+'-H'+(Number(d.slice(5,7))<=6?'1':'2');
function web(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}}
export function centerRegister(root,kind,site,api){
 const {state,esc,canEdit,openDrawer,closeDrawer,saveRow,uid,today,toast}=api,exp=kind==='expense';
 const render=()=>centerRegister(root,kind,site,api);
 const list=state.memos.filter(m=>m.category===categories[kind]).flatMap(m=>{try{const v=JSON.parse(m.content);return v.site===site&&(!exp||period(m.date)===state.half)?[{m,v}]:[]}catch{return []}}).sort((a,b)=>b.m.date.localeCompare(a.m.date));
 const total=list.reduce((n,{v})=>n+v.amount,0);
 root.innerHTML=`<section class="desk-hero"><div><span class="desk-period">${esc(site)} · ${exp?esc(state.half):'상시 관리'}</span><h2>${exp?'안전관리 사용 비용':'외부 업무 · 자료 위치'}</h2><p>${exp?'선택 반기에 실제로 사용한 금액과 증빙 위치를 기록합니다.':'위험성평가·도급안전관리 원본은 옮기지 않고 주소나 보관 경로만 연결합니다.'}</p></div></section>
 <div class="desk-reports"><strong>${exp?'사용 합계 '+total.toLocaleString('ko-KR')+'원':'등록 위치 '+list.length+'곳'}</strong>${canEdit()?'<button class="btn primary" id="centerNew">'+(exp?'비용 등록':'업무 위치 등록')+'</button>':''}<a class="btn" href="#/sejong">센터 홈</a></div>
 ${list.map(({m,v},i)=>`<section class="card" style="padding:16px;margin:8px 0;overflow-wrap:anywhere"><strong>${esc(m.title)}</strong> · ${esc(v.type)} ${exp?' · '+esc(m.date)+' · '+v.amount.toLocaleString('ko-KR')+'원':''}<p>${esc(v.note||'')}</p>${web(v.url)?`<a class="btn" href="${esc(web(v.url))}" target="_blank" rel="noopener noreferrer">원본 사이트 열기</a>`:''}${v.path?`<p>보관 위치: <code>${esc(v.path)}</code></p>`:''}${canEdit()?`<button class="btn" data-entry="${i}">수정</button>`:''}</section>`).join('')||'<p class="card" style="padding:18px">아직 등록된 내역이 없습니다.</p>'}`;
 function edit(item){
  if(!canEdit())return;
  const m=item?.m||{},v=item?.v||{};
  const f=(name,label,val='',type='text')=>`<label class="fld">${label}<input class="inp" name="${name}" type="${type}" value="${esc(val)}"></label>`;
  openDrawer({title:exp?'사용 비용 기록':'외부 업무 위치',code:site,editable:true,body:
   '<label class="fld">구분<select class="inp" name="type">'+types[kind].map(t=>`<option ${v.type===t?'selected':''}>${t}</option>`).join('')+'</select></label>'+
   f('title',exp?'사용 내역':'업무명',m.title||'')+(exp?f('date','지출일',m.date||today(),'date')+f('amount','실제 사용 금액 (원)',v.amount??'','number'):'')+f('url','원본 사이트 또는 증빙 주소',v.url)+f('path','PC·공유 폴더 경로',v.path)+f('note','담당 부서 · 설명',v.note)+'<p>다른 계정에서도 보이는 공동 자료입니다. 비밀번호나 비밀 주소는 입력하지 마세요. PC 경로는 해당 PC에서만 이용할 수 있습니다.</p>',
   async onSave(body){const get=k=>body.querySelector('[name="'+k+'"]').value.trim(),title=get('title'),url=get('url'),path=get('path'),date=exp?get('date'):today(),amount=exp?Number(get('amount')):0;
    if(!title||(!exp&&!url&&!path)||(url&&!web(url))||(exp&&(!Number.isSafeInteger(amount)||amount<=0||!date||period(date)!==state.half))){toast(exp?'내역, 선택 반기에 해당하는 지출일, 양의 정수 금액과 주소를 확인하세요.':'업무명과 웹 주소 또는 보관 위치를 확인하세요.','bad');return}
    const res=await saveRow('memos',{...m,id:m.id||uid('center'),date,category:categories[kind],title,content:JSON.stringify({site,type:get('type'),amount,url,path,note:get('note')})});
    closeDrawer();render();toast(res.ok?(res.local?'기기에 저장했습니다.':'공동 저장했습니다.'):'기기 저장됨 · 서버 동기화 실패: '+res.error,res.ok?'ok':'bad');
   }});
 }
 root.querySelector('#centerNew')?.addEventListener('click',()=>edit());
 root.querySelectorAll('[data-entry]').forEach(b=>b.onclick=()=>edit(list[Number(b.dataset.entry)]));
}
