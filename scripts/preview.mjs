import { previewBackend, previewRuntime } from "./preview-runtime.mjs";

const preview = await previewRuntime({ port: Number(process.env.MIZAN_PREVIEW_PORT || 8787) });
const { runtime, origin, bindings } = preview;
const admin = (path) => runtime.dispatchFetch(origin + path, {
  method: "POST",
  headers: { authorization: "Bearer " + bindings.ADMIN_TOKEN, "content-type": "application/json" },
  body: "{}",
});
const warmed = await admin("/v1/admin/commercial/probe");
if (!warmed.ok) {
  await runtime.dispose();
  throw new Error("The local inference fixture did not initialize.");
}
const timer = setInterval(async () => {
  await admin("/v1/admin/commercial/probe");
  await admin("/v1/admin/commercial/reconcile");
}, 60_000);
for (const event of ["SIGINT", "SIGTERM"]) process.once(event, async () => {
  clearInterval(timer);
  await runtime.dispose();
});
console.log("Mizan AI Hub local fixture preview at " + origin + " (" + previewBackend() + ")");
