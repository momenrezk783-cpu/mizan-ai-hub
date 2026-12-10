import { fail, json } from "../lib/http.js";
import { bodyJson, now, rate, s } from "./shared.js";

// Reviewed instruction-only skills. Installation does not grant any tool or external access.
const skills = Object.freeze([
  {id:"business-writing",version:1,name:"Business writing",name_ar:"الكتابة للأعمال",description:"Draft and revise clear business communications.",description_ar:"صياغة ومراجعة مراسلات الأعمال.",instruction:"Write clear, audience-appropriate business communications. Distinguish supplied facts from assumptions. Do not claim that a draft has been sent."},
  {id:"code-review",version:1,name:"Code review",name_ar:"مراجعة الكود",description:"Review supplied code for correctness and security.",description_ar:"مراجعة الكود المقدم للصحة والأمان.",instruction:"Review supplied code for correctness, security, maintainability and test coverage. Prioritize concrete findings with evidence. Never claim to have run code or tests unless the user supplied verified results."},
  {id:"data-analysis",version:1,name:"Data analysis",name_ar:"تحليل البيانات",description:"Analyze supplied data and identify limitations.",description_ar:"تحليل البيانات المقدمة وتوضيح حدودها.",instruction:"Analyze the supplied data, identify assumptions and missing values, and explain meaningful findings. Do not invent data or claim to have executed calculations using unavailable tools."},
  {id:"research-summary",version:1,name:"Research synthesis",name_ar:"تلخيص الأبحاث",description:"Synthesize supplied sources without inventing evidence.",description_ar:"استخلاص النتائج من المصادر المقدمة.",instruction:"Synthesize the sources supplied by the user. Distinguish evidence, inference and uncertainty; identify conflicts and missing evidence. Do not invent citations or claim to browse."},
].map(Object.freeze));

function findSkill(id) {
  const skill=skills.find(item=>item.id===id);
  if (!skill) throw fail(404,"skill_not_found","Skill not found.");
  return skill;
}
export function publicSkills() {
  return skills.map(({instruction,...item})=>({...item,kind:"instruction",permissions:[]}));
}
export async function installedSkills(db,tenantId) {
  const {results}=await s(db,"SELECT skill_id,version,installed_at FROM marketplace_skills WHERE tenant_id=? ORDER BY skill_id",tenantId).all();
  return results.filter(row=>skills.some(item=>item.id===row.skill_id&&item.version===row.version));
}
export async function marketplaceAccount({env,account,request},method) {
  const db=env.DB, tenantId=account.id;
  if(method==="GET") return json({skills:publicSkills(),installed:await installedSkills(db,tenantId)});
  await rate(db,"marketplace:"+tenantId,20,60);
  const body=await bodyJson(request,2048);
  const skill=findSkill(body.skill_id);
  if(method==="POST"){
    await s(db,"INSERT INTO marketplace_skills (tenant_id,skill_id,version,installed_at) VALUES (?,?,?,?) ON CONFLICT(tenant_id,skill_id) DO UPDATE SET version=excluded.version,installed_at=excluded.installed_at WHERE marketplace_skills.version<>excluded.version",tenantId,skill.id,skill.version,now()).run();
  }else if(method==="DELETE"){
    await s(db,"DELETE FROM marketplace_skills WHERE tenant_id=? AND skill_id=?",tenantId,skill.id).run();
  }else throw fail(405,"method_not_allowed","Method not allowed.");
  return json({skills:publicSkills(),installed:await installedSkills(db,tenantId)});
}
export async function skillMessages(db,tenantId,skillId,messages) {
  if(skillId===undefined) return messages;
  if(typeof skillId!=="string") throw fail(400,"invalid_skill","Choose one installed skill.");
  const skill=findSkill(skillId);
  const row=await s(db,"SELECT version FROM marketplace_skills WHERE tenant_id=? AND skill_id=?",tenantId,skill.id).first();
  if(row?.version!==skill.version) throw fail(403,"skill_not_installed","Install this skill in your account first.");
  return [{role:"system",content:skill.instruction},...messages];
}
