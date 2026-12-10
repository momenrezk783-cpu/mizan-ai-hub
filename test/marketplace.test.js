import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { publicSkills, skillMessages, installedSkills } from "../src/commercial/marketplace.js";
import { marketplacePage } from "../src/web/marketplace.js";

function db(rows) {
  return {prepare(sql){return {bind(...params){
    assert.match(sql,/tenant_id=\?/);
    const matching=rows.filter(r=>r.tenant_id===params[0]&&(!params[1]||r.skill_id===params[1]));
    return {first:async()=>matching[0],all:async()=>({results:matching})};
  }}}};
}
test("only installed current-version skills are usable by the authenticated tenant",async()=>{
  const database=db([{tenant_id:"a",skill_id:"code-review",version:1},{tenant_id:"b",skill_id:"business-writing",version:0}]);
  const messages=[{role:"user",content:"Review"}];
  assert.equal(await skillMessages(database,"a",undefined,messages),messages);
  const enriched=await skillMessages(database,"a","code-review",messages);
  assert.equal(enriched[0].role,"system");
  assert.deepEqual(enriched.slice(1),messages);
  await assert.rejects(skillMessages(database,"b","code-review",messages),{status:403});
  await assert.rejects(skillMessages(database,"b","business-writing",messages),{status:403});
  await assert.rejects(skillMessages(database,"a","unknown",messages),{status:404});
  assert.equal((await installedSkills(database,"a")).length,1);
  assert.equal((await installedSkills(database,"b")).length,0);
});
test("public registry advertises instructions only and no external permissions",()=>{
  for(const item of publicSkills()){
    assert.equal(item.kind,"instruction");
    assert.deepEqual(item.permissions,[]);
    assert.equal("instruction" in item,false);
  }
});
test("bilingual marketplace renders actual skills and compiles browser script",()=>{
  for(const ar of [true,false]){
    const page=marketplacePage({ar,baseUrl:"https://ai.example.com"});
    assert.match(page,/data-skill="code-review"/);
    assert.match(page,/mizan_skill/);
    assert.match(page,/\/v1\/account\/marketplace/);
    assert.doesNotThrow(()=>new vm.Script(page.split("<script>")[1].split("</script>")[0]));
  }
});
