import { createRemoteJWKSet, jwtVerify } from 'jose';

const projects = new Map();
const reject = (message,status=400) => { throw Object.assign(new Error(message),{status}); };
function line(value,max=240){
  if(typeof value !== 'string' || !value.trim() || value.length>max) reject('필수 입력값과 길이를 확인하세요.');
  return value.trim();
}
function transition(old,cmd,actor){
  const now=new Date().toISOString();
  if(!old){
    if(cmd.action!=='create' || !['permit','tbm','metrics'].includes(cmd.kind)) reject('기록을 찾지 못했습니다.',404);
    if(cmd.kind==='metrics'){
      const site=line(cmd.site),plan=cmd.plan,risk=cmd.risk,since=cmd.since;
      if(![plan,risk].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000)) reject('계획과 실시 건수를 확인하세요.');
      if(since && (!/^\d{4}-\d{2}-\d{2}$/.test(since)||isNaN(Date.parse(since))||new Date(since).toISOString().slice(0,10)!==since||since>now.slice(0,10))) reject('무재해 기준일을 확인하세요.');
      return {id:cmd.id,kind:cmd.kind,site,plan,risk,since:since||'',created:now,owner:actor.id,ownerLogin:actor.login};
    }
    const site=line(cmd.site), title=line(cmd.title), detail=line(cmd.detail,4000);
    const attendees=cmd.kind==='tbm' ? [...new Set(line(cmd.attendees,1500).toLowerCase().split(/[\s,]+/).filter(Boolean))] : [];
    if(attendees.some(x=>!(/^[a-z][a-z0-9._-]{2,31}$/).test(x)||/^guest0[1-3]$/.test(x))) reject('참석자는 개인 로그인 아이디로 지정하세요.');
    const type=cmd.kind==='permit'?line(cmd.type):'';
    const checks=cmd.kind==='permit'?PERMITS[type]:[];
    if(!Array.isArray(checks)|| (cmd.kind==='permit' && (!Array.isArray(cmd.checked)||!checks.every(x=>cmd.checked.includes(x))))) reject('유형별 확인 항목을 모두 점검하세요.');
    const attachments=cmd.attachments||[];
    if(!Array.isArray(attachments)||attachments.length>12||JSON.stringify(attachments).length>10000) reject('첨부자료는 최대 12개입니다.');
    if(attachments.some(a=>!a||!['file','link'].includes(a.kind)||(a.kind==='file'&&a.storage!=='r2')||(a.kind==='link'&&!/^https?:\/\//i.test(a.url)))) reject('공유 가능한 파일 또는 링크로 등록하세요.');
    return {id:cmd.id,kind:cmd.kind,site,title,detail,type,checks,attendees,attachments,signatures:[],owner:actor.id,ownerLogin:actor.login,created:now,status:cmd.kind==='permit'?'신청':'서명 진행',history:[]};
  }
  if(cmd.action==='sign'){
    if(old.kind!=='tbm'||!old.attendees.includes(actor.login)||old.signatures.some(x=>x.id===actor.id)) reject('본인에게 지정된 미서명 회의만 확인할 수 있습니다.',403);
    if(cmd.consent!==true) reject('서명 확인이 필요합니다.');
    old.signatures.push({id:actor.id,login:actor.login,time:now});
    if(old.signatures.length===old.attendees.length) old.status='서명 완료';
  }else{
    if(old.kind!=='permit') reject('작업허가 기록을 선택하세요.');
    if(['approve','reject'].includes(cmd.action)){
      if(!['master','head','guest'].includes(actor.role)||old.owner===actor.id) reject('신청자와 다른 결재 계정이 필요합니다.',403);
      if(old.status!=='신청') reject('이미 처리된 신청입니다.',409);
      old.status=cmd.action==='approve'?'승인':'반려';
    }else if(cmd.action==='finish' && old.status==='승인' && old.owner===actor.id) old.status='완료 확인';
    else reject('현재 단계에서 처리할 수 없습니다.',409);
    old.history.push({status:old.status,login:actor.login,id:actor.id,time:now,note:line(cmd.note,1000)});
  }
  return old;
}
import { PERMITS } from '../../../js/data/permit-types.js';
export class FieldBook {
  constructor(state){this.db=state.storage;}
  async fetch(request){
    const {actor,cmd}=await request.json();
    if(cmd.action==='list'){
      const rows=await this.db.list({prefix:'r:',startAfter:cmd.cursor||'r:',limit:51});
      const entries=[...rows];return Response.json({rows:entries.slice(0,50).map(x=>x[1]),cursor:entries.length>50?entries[49][0]:null});
    }
    try{
      if(!/^[a-f0-9-]{36}$/.test(cmd.id)) reject('기록 번호 오류');
      if(cmd.action!=='sign'&&!['master','safety','head','guest'].includes(actor.role)) reject('작성 권한이 없습니다.',403);
      const row=await this.db.transaction(async tx=>{
        const key='r:'+cmd.id,old=await tx.get(key);
        if(old && cmd.action==='create') reject('이미 등록된 기록입니다.',409);
        const next=transition(old,cmd,actor);await tx.put(key,next);return next;
      });return Response.json(row);
    }catch(e){return Response.json({error:e.message},{status:e.status||500});}
  }
}
export default {async fetch(req,env){
  const headers={'Access-Control-Allow-Origin':env.APP_ORIGIN,'Access-Control-Allow-Headers':'Authorization, Content-Type, apikey','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
  if(req.method==='OPTIONS')return new Response(null,{headers});
  try{
    if(req.method!=='POST')reject('지원하지 않는 요청',405);
    const base=env.SUPABASE_URL,token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
    if(!projects.has(base))projects.set(base,createRemoteJWKSet(new URL(base+'/auth/v1/.well-known/jwks.json')));
    let user;try{user=(await jwtVerify(token,projects.get(base),{issuer:base+'/auth/v1',audience:'authenticated'})).payload;}catch{reject('다시 로그인해 주세요.',401);}
    const profile=await fetch(base+'/rest/v1/shms_profiles?id=eq.'+encodeURIComponent(user.sub)+'&select=login_id,role',{headers:{Authorization:'Bearer '+token,apikey:req.headers.get('apikey')||''}});
    const actor=profile.ok?(await profile.json())[0]:null;if(!actor?.login_id)reject('등록된 계정이 필요합니다.',403);
    const raw=await req.text();if(raw.length>18000)reject('입력이 너무 깁니다.');
    const cmd=JSON.parse(raw);if(!/^20\d\d-H[12]$/.test(cmd.half))reject('반기를 확인하세요.');
    const stub=env.BOOK.get(env.BOOK.idFromName(cmd.half));
    const result=await stub.fetch('https://internal/record',{method:'POST',body:JSON.stringify({actor:{id:user.sub,login:actor.login_id.toLowerCase(),role:actor.role},cmd})});
    return new Response(result.body,{status:result.status,headers:{...headers,'Content-Type':'application/json'}});
  }catch(e){return Response.json({error:e.message},{status:e.status||400,headers});}
}};
