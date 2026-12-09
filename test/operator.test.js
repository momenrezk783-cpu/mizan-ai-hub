import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import {operatorPage} from "../src/web/operator.js";
test("operator shell is private-data free, noncached and has valid script",async()=>{
 const page=await worker.fetch(new Request("https://example.test/admin/commercial"),{COMMERCIAL_MODE:"early-access",ADMIN_TOKEN:"synthetic_secret"},{}), html=await page.text();
 assert.equal(page.status,200);assert.equal(page.headers.get("cache-control"),"no-store");
 assert.match(page.headers.get("content-security-policy"),/frame-ancestors 'none'/);
 assert.doesNotMatch(html,/synthetic_secret|localStorage|sessionStorage/);
 for(const action of ["wallet/confirm","wallet/refund","funding","probe","settlement","activate"])assert.ok(html.includes(action));
 assert.match(html,/textContent/);assert.doesNotMatch(html,/innerHTML/);
 assert.doesNotThrow(()=>new Function(operatorPage().split("<script>")[1].split("</script>")[0]));
});
test("operator API refuses unauthenticated account listing",async()=>{
 const res=await worker.fetch(new Request("https://example.test/v1/admin/commercial/accounts"),{COMMERCIAL_MODE:"early-access",ADMIN_TOKEN:"synthetic_secret"},{});
 assert.equal(res.status,401);
});
