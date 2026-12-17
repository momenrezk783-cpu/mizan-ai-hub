import { layout } from "./pages.js";
import { publicSkills } from "../commercial/marketplace.js";
import { INTEGRATION_LIST } from "../integrations/catalog.js";
import { esc } from "./pages.js";

export function marketplacePage({ar,baseUrl}){
  const l=(en,a)=>ar?a:en, suffix=ar?"?lang=ar":"";
  const labels={install:l("Install","تثبيت"),remove:l("Remove","إزالة"),installed:l("Installed","مثبتة"),
    signin:l("Sign in to install skills","سجّل الدخول لتثبيت المهارات"),error:l("Could not complete the request.","تعذر إكمال الطلب."),
    login:l("Sign in","تسجيل الدخول"),use:l("Use via API","استخدم عبر API")};
  const cards=publicSkills().map(skill=>`<article class="card" data-skill="${esc(skill.id)}"><h3>${esc(ar?skill.name_ar:skill.name)}</h3><p>${esc(ar?skill.description_ar:skill.description)}</p><p><code>${esc(skill.id)}</code></p><p data-state></p><button class="btn" type="button" data-action disabled>${labels.install}</button></article>`).join("");
  const body=`<main class="wrap hero"><h1>Mizan Marketplace</h1><p class="lead">${l("Add reviewed skills to your AI API account. Skills guide responses without granting account access.","أضف مهارات مراجعة إلى حساب الذكاء الاصطناعي. توجه المهارات الإجابات دون منح صلاحيات الوصول للحسابات.")}</p>
  <p id="market-status" role="status"></p><p><a href="/account${suffix}">${labels.login}</a> · <a href="/marketplace${ar?"":"?lang=ar"}">${ar?"English":"العربية"}</a></p>
  <h2>${l("Skills","المهارات")}</h2><div class="grid">${cards}</div>
  <h2 style="margin-top:28px">${l("Use an installed skill","استخدم مهارة مثبتة")}</h2><p>${l("Include the skill ID in your existing authenticated chat request. Normal token charges apply.","أرسل معرّف المهارة في طلب المحادثة المعتاد الموثق. تُطبق تكلفة التوكنز المعتادة.")}</p><pre>{"model":"MODEL_ID","mizan_skill":"code-review","messages":[{"role":"user","content":"Review this code"}]}</pre>
  <h2>${l("Integrations","التكاملات")}</h2><p>${l("Connect your own account through secure authorization. Connecting does not grant the AI permission to execute actions.","اربط حسابك عبر التفويض الآمن. الربط وحده لا يمنح النموذج صلاحية تنفيذ إجراءات.")}</p>
  <p id="connections-status" role="status"></p><button id="complete-connection" type="button" class="btn" hidden>${l("Confirm connection","أكد الربط")}</button><div id="connections" class="grid"></div>
  <h2>${l("Tools","الأدوات")}</h2><p>${l("Enable tools for your tenant API keys. External tools may consume a separately limited provider allowance.","فعّل الأدوات لمفاتيح API الخاصة بحسابك. قد تستهلك الأدوات الخارجية حصة محدودة منفصلة لدى المزود.")}</p>
  <p id="tools-status" role="status"></p><div id="tools" class="grid"></div>
  <pre>POST /v1/tools/call
{"tool_id":"text-stats","arguments":{"text":"Hello Mizan"}}</pre>
  <p>${l("Automatic model tool calling and custom remote MCP connections are not available yet.","استدعاء الأدوات تلقائيًا من النموذج وربط خوادم MCP الخارجية غير متاحين بعد.")}</p>
  </main>`;
  const integrationNames=Object.fromEntries(INTEGRATION_LIST.map(app=>[app.id,app.name]));
  const script=`
const t=${JSON.stringify(labels)};
const status=document.getElementById("market-status");
const cards=[...document.querySelectorAll("[data-skill]")];
let installed=new Set(),signed=false,busy=false;
function render(){
  for(const card of cards){
    const active=installed.has(card.dataset.skill), button=card.querySelector("[data-action]");
    card.querySelector("[data-state]").textContent=active?t.installed:"";
    button.textContent=active?t.remove:t.install;
    button.disabled=!signed||busy;
  }
}
async function request(method="GET",skill){
  const response=await fetch("/v1/account/marketplace",{method,cache:"no-store",
    ...(method==="GET"?{}:{headers:{"content-type":"application/json"},body:JSON.stringify({skill_id:skill})})});
  if(response.status===401){signed=false;installed.clear();status.textContent=t.signin;return;}
  if(!response.ok)throw Error(t.error);
  const result=await response.json();signed=true;installed=new Set(result.installed.map(s=>s.skill_id));status.textContent="";
}
for(const card of cards)card.querySelector("[data-action]").addEventListener("click",async()=>{
  if(!signed||busy)return;
  busy=true;render();
  try{await request(installed.has(card.dataset.skill)?"DELETE":"POST",card.dataset.skill);}
  catch{status.textContent=t.error;}
  finally{busy=false;render();}
});
request().catch(()=>status.textContent=t.error).finally(render);
const connStatus=document.getElementById("connections-status"), connBox=document.getElementById("connections"), finish=document.getElementById("complete-connection");
const ct=${JSON.stringify({connect:l("Connect","ربط"),revoke:l("Revoke","إلغاء التفويض"),confirm:l("Revoke this connection?","هل تريد إلغاء التفويض؟"),disabled:l("Not configured","غير متاح حاليًا"),connected:l("Connected","متصل"),pending:l("Pending authorization","بانتظار التفويض"),revoked:l("Revoked","ملغى")})};
async function connectionRequest(action="",body){
  const response=await fetch("/v1/account/connections"+(action?"/"+action:""),{cache:"no-store",...(action?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
  if(response.status===401)throw Error(t.signin);
  if(!response.ok)throw Error(t.error);
  return response.json();
}
function connectionButton(text,fn,disabled=false){
  const button=document.createElement("button");button.type="button";button.className="btn";button.textContent=text;button.disabled=disabled;
  button.onclick=async()=>{button.disabled=true;try{await fn();}catch(e){connStatus.textContent=e.message;}finally{button.disabled=disabled;}};
  return button;
}
async function loadConnections(){
  const data=await connectionRequest();
  const names=${JSON.stringify(integrationNames)};
  connBox.replaceChildren(...data.apps.map(app=>{
    const card=document.createElement("article");card.className="card";
    const h=document.createElement("h3");h.textContent=names[app.id]||app.id;card.append(h);
    const current=data.connections.filter(c=>c.app===app.id&&c.status!=="revoked");
    for(const c of current){
      const p=document.createElement("p");p.textContent=ct[c.status];card.append(p);
      if(c.status==="connected")card.append(connectionButton(ct.revoke,async()=>{
        if(confirm(ct.confirm)){await connectionRequest("revoke",{id:c.id});await loadConnections();}
      }));
    }
    if(!current.some(c=>c.status==="connected"))card.append(connectionButton(app.enabled?ct.connect:ct.disabled,async()=>{
      const result=await connectionRequest("connect",{app:app.id});location.assign(result.redirect_url);
    },!app.enabled));
    return card;
  }));
}
const callback=new URL(location.href), session=callback.searchParams.get("session_uri");
if(session){
  callback.searchParams.delete("session_uri");history.replaceState(null,"",callback.pathname+callback.search);
  finish.hidden=false;
  finish.onclick=async()=>{finish.disabled=true;try{await connectionRequest("complete",{session_uri:session});finish.hidden=true;await loadConnections();}catch(e){connStatus.textContent=e.message;}finally{finish.disabled=false;}};
}
loadConnections().catch(e=>connStatus.textContent=e.message);
const toolBox=document.getElementById("tools"),toolStatus=document.getElementById("tools-status");
const tt=${JSON.stringify({enable:l("Enable","تفعيل"),disable:l("Disable","إيقاف"),unavailable:l("Not configured","غير متاح حاليًا"),confirm:l("Allow your tenant API keys to use this tool?","هل تسمح لمفاتيح API التابعة لحسابك باستخدام الأداة؟")})};
async function toolsRequest(method="GET",tool_id){
  const res=await fetch("/v1/account/tools",{method,cache:"no-store",...(method==="GET"?{}:{headers:{"content-type":"application/json"},body:JSON.stringify({tool_id})})});
  if(res.status===401)throw Error(t.signin);
  if(!res.ok)throw Error(t.error);
  return res.json();
}
async function loadTools(){
  const data=await toolsRequest();
  toolBox.replaceChildren(...data.tools.map(tool=>{
    const card=document.createElement("article");card.className="card";
    const title=document.createElement("h3");title.textContent=${ar}?tool.name_ar:tool.name;
    const desc=document.createElement("p");desc.textContent=${ar}?tool.description_ar:tool.description;
    const code=document.createElement("code");code.textContent=tool.id;
    card.append(title,desc,code,document.createElement("br"),connectionButton(tool.granted?tt.disable:tool.enabled?tt.enable:tt.unavailable,async()=>{
      try{
        if(!tool.granted&&!confirm(tt.confirm))return;
        await toolsRequest(tool.granted?"DELETE":"POST",tool.id);await loadTools();
      }catch(e){toolStatus.textContent=e.message;}
    },!tool.enabled&&!tool.granted));
    return card;
  }));
}
loadTools().catch(e=>toolStatus.textContent=e.message);
`;
  return layout({active:"/marketplace",title:"Mizan Marketplace",description:l("Skills for Mizan AI Hub","مهارات ميزان"),body,script,baseUrl,language:ar?"ar":"en",commercial:true});
}
