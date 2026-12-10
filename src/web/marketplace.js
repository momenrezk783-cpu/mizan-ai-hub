import { layout } from "./pages.js";
import { publicSkills } from "../commercial/marketplace.js";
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
  <h2>${l("Integrations and tools","التكاملات والأدوات")}</h2><p>${l("External account connections and remote tool execution are not available yet.","ربط الحسابات الخارجية وتنفيذ الأدوات عن بُعد غير متاحين بعد.")}</p>
  </main>`;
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
`;
  return layout({title:"Mizan Marketplace",description:l("Skills for Mizan AI Hub","مهارات ميزان"),body,script,baseUrl,language:ar?"ar":"en",commercial:true});
}
