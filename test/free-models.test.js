import test from "node:test";
import assert from "node:assert/strict";
import { buildFreeCatalog, classifyFreeModel, eligibleModel } from "../src/commercial/free-models.js";

const text = { input_modalities: ["text"], output_modalities: ["text"] };
const entry = (id, prompt = "0", completion = "0", extra = {}) => ({ id, name: id, architecture: text, context_length: 8192, pricing: { prompt, completion, ...extra } });

test("only explicit zero-price free variants are eligible", () => {
  assert.equal(classifyFreeModel(entry("a/x:free")).eligible, true);
  assert.equal(classifyFreeModel(entry("a/x")).reason, "not_free_variant");
  assert.equal(classifyFreeModel(entry("a/x:free", "0.000001", "0")).reason, "nonzero_price");
  assert.equal(classifyFreeModel(entry("a/x:free", "0", "0.000002")).reason, "nonzero_price");
});

test("the suffix alone is never proof: non-zero or unknown extras exclude the model", () => {
  assert.equal(classifyFreeModel(entry("a/x:free", "0", "0", { request: "0.01" })).reason, "extra_fee");
  assert.equal(classifyFreeModel(entry("a/x:free", "0", "0", { internal_reasoning: "0.01" })).reason, "extra_fee");
  assert.equal(classifyFreeModel(entry("a/x:free", "0", "0", { overrides: [{}] })).reason, "conditional_pricing");
  // A malformed price ("") is uncertain, not zero, so the model is excluded.
  assert.equal(classifyFreeModel(entry("a/x:free", "", "0")).eligible, false);
});

test("non-text models and malformed ids are excluded", () => {
  const image = { ...entry("a/img:free"), architecture: { input_modalities: ["text"], output_modalities: ["image"] } };
  assert.equal(classifyFreeModel(image).reason, "unsupported_modality");
  assert.equal(classifyFreeModel({ id: 42 }).reason, "invalid_id");
});

test("privacy labels default to unknown and never conflate retention with training", () => {
  const model = classifyFreeModel(entry("a/x:free")).model;
  assert.equal(model.privacy.training_on_inputs, "unknown");
  assert.equal(model.privacy.prompt_retention, "unknown");
  assert.equal(model.privacy.verified, false);
});

test("the catalog is built dynamically with stable order and recorded exclusions", () => {
  const catalog = buildFreeCatalog([entry("z/last:free"), entry("a/first:free"), entry("paid/model", "0.000001"), entry("a/first:free")]);
  assert.deepEqual(catalog.models.map((m) => m.id), ["a/first:free", "z/last:free"]);
  assert.ok(catalog.excluded.some((e) => e.id === "paid/model" && e.reason === "not_free_variant"));
});

test("an approved allowlist restricts public display without changing eligibility", () => {
  const catalog = buildFreeCatalog([entry("a/one:free"), entry("b/two:free")], { approved: ["b/two:free"] });
  assert.deepEqual(catalog.models.map((m) => m.id), ["b/two:free"]);
  assert.ok(catalog.excluded.some((e) => e.id === "a/one:free" && e.reason === "not_approved"));
});

test("eligibleModel re-checks by id at call time", () => {
  const entries = [entry("a/x:free")];
  assert.equal(eligibleModel(entries, "a/x:free").id, "a/x:free");
  assert.equal(eligibleModel(entries, "missing"), null);
  assert.equal(eligibleModel([entry("a/x:free", "0.001")], "a/x:free"), null);
});
