import test from "node:test";
import assert from "node:assert/strict";
import { invoicePdf, reconcileJobs, sendMail } from "../src/commercial/zoho.js";
import { previewRuntime } from "../scripts/preview-runtime.mjs";

test("Zoho REST outbox recovers a confirmed payment after a lost response without re-posting it", async (t) => {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  const db = preview.db;
  const tenant = "tenant-zoho";
  const topup = "topup-zoho";
  const customer = { id: tenant, email: "zoho@example.test" };
  await db.batch([
    db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES (?, ?, ?, ?)").bind(tenant, tenant, "Test customer", customer.email),
    db.prepare("INSERT INTO commercial_accounts VALUES (?, ?, 'en', unixepoch())").bind(customer.email, tenant),
    db.prepare("INSERT INTO credit_wallets (tenant_id) VALUES (?)").bind(tenant),
    db.prepare("INSERT INTO credit_topups (id, tenant_id, idem_key, provider, mode, piastres) VALUES (?, ?, ?, 'xpay', 'sandbox', 4900)")
      .bind(topup, tenant, "local-key"),
    db.prepare("UPDATE credit_topups SET state = 'paid', paid_at = unixepoch(), provider_payment = 'payment-test' WHERE id = ?")
      .bind(topup),
    db.prepare("INSERT INTO commercial_jobs (id, tenant_id, kind, payload) VALUES ('contact-test', ?, 'contact', '')").bind(tenant),
    db.prepare("INSERT INTO commercial_jobs (id, tenant_id, kind, payload) VALUES ('ticket-test', ?, 'ticket', ?)")
      .bind(tenant, JSON.stringify({ subject: "Test", message: "Sample" })),
  ]);
  const env = {
    DB: db, COMMERCIAL_MODE: "sandbox", COMMERCIAL_ORIGIN: "https://preview.example",
    ZOHO_CLIENT_ID: "test-id", ZOHO_CLIENT_SECRET: "test-secret", ZOHO_REFRESH_TOKEN: "test-refresh",
    ZOHO_MAIL_ACCOUNT_ID: "test-mail", ZOHO_FROM_EMAIL: "hub@example.test",
    ZOHO_INVOICE_ORG_ID: "test-org", ZOHO_EGP_CURRENCY_ID: "egp-id",
    ZOHO_CRM_ENABLED: "true", ZOHO_DESK_ORG_ID: "desk-org", ZOHO_DESK_DEPARTMENT_ID: "desk-dept",
  };
  const invoice = { invoice_id: "invoice-test", customer_id: "customer-test", currency_code: "EGP",
    invoice_number: "MAH-" + topup, total: 49, balance: 49 };
  let remoteInvoice;
  let remotePayment;
  let posted = 0;
  let emails = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    const body = options.body && options.method === "POST" && typeof options.body === "string"
      ? JSON.parse(options.body) : null;
    switch (url.pathname) {
      case "/oauth/v2/token": return Response.json({ access_token: "zoho-access" });
      case "/api/accounts/test-mail/messages":
        assert.equal(body.toAddress, customer.email);
        emails += 1;
        return Response.json({ status: { code: 200 } });
      case "/crm/v8/Contacts/upsert":
        assert.deepEqual(body.duplicate_check_fields, ["Email"]);
        return Response.json({ data: [{ status: "success", details: { id: "crm-id" } }] });
      case "/api/v1/tickets":
        assert.equal(body.departmentId, "desk-dept");
        return Response.json({ id: "desk-id", ticketNumber: "10" });
      case "/invoice/v3/contacts":
        if (!body) return Response.json({ code: 0, contacts: [] });
        assert.equal(body.currency_id, "egp-id");
        return Response.json({ code: 0, contact: { contact_id: "customer-test", currency_code: "EGP" } });
      case "/invoice/v3/invoices":
        if (!body) return Response.json({ code: 0, invoices: remoteInvoice ? [remoteInvoice] : [] });
        assert.equal(body.invoice_number, invoice.invoice_number);
        remoteInvoice = invoice;
        return Response.json({ code: 0, invoice });
      case "/invoice/v3/invoices/invoice-test/payments":
        return Response.json({ code: 0, payments: remotePayment ? [remotePayment] : [] });
      case "/invoice/v3/customerpayments":
        posted += 1;
        assert.equal(body.amount, 49);
        assert.equal(body.invoices[0].invoice_id, "invoice-test");
        remotePayment = { reference_number: body.reference_number, amount: body.amount };
        remoteInvoice.balance = 0;
        throw new Error("Payment was recorded before the connection dropped");
      case "/invoice/v3/invoices/pdf":
        assert.equal(url.searchParams.get("invoice_ids"), "invoice-test");
        return new Response("%PDF-1.4", { headers: { "content-type": "application/pdf" } });
      default: throw new Error("Unexpected Zoho request");
    }
  });
  await sendMail(env, customer.email, "Verify", "A sample verification message");
  assert.equal(await reconcileJobs(env), 4);
  const invoiceState = () => db.prepare("SELECT state FROM commercial_jobs WHERE id = ?").bind("invoice:" + topup).first();
  assert.equal((await invoiceState()).state, "ready");
  await db.prepare("UPDATE commercial_jobs SET available_at = 0 WHERE id = ?").bind("invoice:" + topup).run();
  assert.equal(await reconcileJobs(env), 1);
  assert.equal((await invoiceState()).state, "done");
  assert.equal(posted, 1);
  assert.equal(emails, 2);
  assert.equal((await invoicePdf(env, customer, topup)).headers.get("content-type"), "application/pdf");
  assert.equal((await invoicePdf(env, { id: "other" }, topup)).status, 404);
});
