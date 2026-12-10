import test from "node:test";
import assert from "node:assert/strict";
import { catalogQuotes, quoteRate, fetchPublicCatalog } from "../src/commercial/public-catalog.js";

const model=(id,prompt,completion,extra={})=>({id,name:id,architecture:{input_modalities:["text"],output_modalities:["text"]},pricing:{prompt,completion,...extra}});
test("reference prices and positive low-cost rates round upwards",()=>{
  assert.equal(quoteRate("0.00000017","input"),22_000_000);
  assert.equal(quoteRate("0.00000036","output"),45_000_000);
  assert.equal(quoteRate("0","input"),0);
  assert.equal(quoteRate("0.00000000001","output"),10_000);
  for(const bad of ["-1","",null,"Infinity"," 0","NaN"]) assert.equal(quoteRate(bad,"input"),null);
});
test("catalog prices only fixed text-token rates and does not grant access",()=>{
  const rows=catalogQuotes([
    model("gpt", "0.00000017","0.00000036"),
    model("router","-1","-1"),model("request","0","0",{request:"0.01"}),
    model("conditional","0","0",{overrides:[{}]}),model("free","0","0"),
    model("reasoning","0","0",{internal_reasoning:"0.01"}),model("gpt","0","0"),
    {...model("image","0","0"),architecture:{input_modalities:["text"],output_modalities:["image"]}},
  ]);
  assert.equal(rows.length,7);
  for(const row of rows){
    assert.equal(row.quote_only,true);
    assert.equal("available" in row,false);
    assert.equal(row.text_token_quote,["gpt","free"].includes(row.id));
  }
  assert.equal(rows.find(m=>m.id==="gpt").input_micros_per_million,22_000_000);
});
test("uses public metadata only; no credential or paid inference",async()=>{
  const result=await fetchPublicCatalog(async(url,options)=>{
    assert.equal(url,"https://openrouter.ai/api/v1/models");
    assert.equal(options.method,undefined);
    assert.equal(options.headers.authorization,undefined);
    return Response.json({data:[model("example","0.000001","0.000002")]});
  });
  assert.equal(result.currency,"EGP");
  assert.equal(result.quote_only,true);
  assert.equal(result.models.length,1);
  await assert.rejects(fetchPublicCatalog(async()=>Response.json({data:[]})),/Empty/);
  await assert.rejects(fetchPublicCatalog(async()=>new Response("",{status:503})),/unavailable/);
});
