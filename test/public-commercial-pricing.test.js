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

test("customer-facing site explains the order, wallet and activation journey without claiming live payments", () => {
  for (const ar of [false,true]) {
    const home = commercialPage({page:"home",ar,baseUrl:"https://ai.example.com"});
    const initial = home.split("<script>")[0];
    assert.doesNotMatch(initial,/early access|pilot|الوصول المبكر|تجريبي/i);
    assert.match(initial,ar?/١٥–٣٠ دقيقة/:/15–30 minutes/);
    assert.match(initial,ar?/بعد تأكيد الدفع/:/after payment confirmation/);
    assert.match(initial,ar?/حسب جاهزية المزود/:/subject to provider readiness/);
    const account = commercialPage({page:"account",ar,baseUrl:"https://ai.example.com"});
    assert.match(account,/<form class="stack" id="login">/);
    assert.match(account,/id="wallet-report" hidden/);
    assert.match(account,/id="topup" hidden/);
    assert.match(account,/id="payment-info"/);
    assert.doesNotThrow(()=>new vm.Script(account.split("<script>")[1].split("</script>")[0]));
  }
});
