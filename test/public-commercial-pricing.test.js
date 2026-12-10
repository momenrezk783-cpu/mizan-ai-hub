import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { commercialPage } from "../src/web/commercial.js";
import { walletEnabled, walletInstructions } from "../src/commercial/manual-wallet.js";

test("public pricing is rendered before JavaScript in both languages", () => {
  for (const ar of [false,true]) {
    const html = commercialPage({page:"home", ar, baseUrl:"https://ai.example.com"});
    const initial = html.split("<script>")[0];
    assert.match(initial,/id="indicative-models"/);
    assert.match(initial,/GPT-OSS 20B/);
    assert.match(initial,/id="solutions"/);
    assert.match(initial,/id="models" hidden/);
    assert.ok(initial.includes(new Intl.NumberFormat(ar?"ar-EG":"en-EG",{style:"currency",currency:"EGP"}).format(22)));
    assert.ok(initial.includes(new Intl.NumberFormat(ar?"ar-EG":"en-EG",{style:"currency",currency:"EGP"}).format(45)));
    assert.doesNotThrow(()=>new vm.Script(html.split("<script>")[1].split("</script>")[0]));
  }
});
test("wallet number alone never enables payment or reveals instructions", () => {
  const env={COMMERCIAL_MODE:"early-access",MANUAL_WALLET_NUMBER:"01000000000",MANUAL_WALLET_ENABLED:"false"};
  assert.equal(walletEnabled(env),false);
  assert.equal(walletInstructions(env,null),null);
  assert.equal(walletEnabled({...env,MANUAL_WALLET_ENABLED:"true"}),false);
  assert.equal(walletEnabled({...env,COMMERCIAL_MODE:"live",MANUAL_WALLET_ENABLED:"true",MANUAL_WALLET_NUMBER:"invalid"}),false);
  assert.equal(walletInstructions({...env,COMMERCIAL_MODE:"live",MANUAL_WALLET_ENABLED:"true"},null),null);
});
