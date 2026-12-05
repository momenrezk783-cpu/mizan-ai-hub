import { external, fixture, now, s } from "./shared.js";

const PRODUCT = "Mizan AI Hub";

export function zohoReady(env, product) {
  if (fixture(env)) return true;
  if (!env.ZOHO_CLIENT_ID || !env.ZOHO_CLIENT_SECRET || !env.ZOHO_REFRESH_TOKEN) return false;
  if (product === "mail") return Boolean(env.ZOHO_MAIL_ACCOUNT_ID && env.ZOHO_FROM_EMAIL);
  if (product === "invoice") return Boolean(env.ZOHO_INVOICE_ORG_ID && env.ZOHO_EGP_CURRENCY_ID);
  if (product === "desk") return Boolean(env.ZOHO_DESK_ORG_ID && env.ZOHO_DESK_DEPARTMENT_ID);
  return product === "crm" && env.ZOHO_CRM_ENABLED === "true";
}

function hosts(env) {
  const region = env.ZOHO_REGION || "com";
  if (!["com", "eu", "in", "com.au", "jp", "ca", "sa", "com.cn"].includes(region)) {
    throw new Error("Unsupported Zoho region");
  }
  return {
    accounts: "https://accounts.zoho." + region,
    api: "https://www.zohoapis." + region,
    desk: "https://desk.zoho." + region,
    mail: "https://mail.zoho." + region,
  };
}

async function accessToken(env) {
  const params = new URLSearchParams({
    grant_type: "refresh_token", refresh_token: env.ZOHO_REFRESH_TOKEN,
    client_id: env.ZOHO_CLIENT_ID, client_secret: env.ZOHO_CLIENT_SECRET,
  });
  const response = await fetch(hosts(env).accounts + "/oauth/v2/token", {
    method: "POST", body: params, redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Zoho authorization failed");
  const data = await response.json();
  if (!data.access_token) throw new Error("Zoho authorization failed");
  return data.access_token;
}

async function sendWithToken(env, token, to, subject, content) {
  const result = await external(hosts(env).mail + "/api/accounts/" + encodeURIComponent(env.ZOHO_MAIL_ACCOUNT_ID) + "/messages", {
    method: "POST", headers: { authorization: "Zoho-oauthtoken " + token },
    body: { fromAddress: env.ZOHO_FROM_EMAIL, toAddress: to, subject, content, mailFormat: "plaintext" },
  });
  if (String(result.status?.code) !== "200") throw new Error("Zoho Mail did not accept message");
}

export async function sendMail(env, to, subject, content) {
  return sendWithToken(env, await accessToken(env), to, subject, content);
}

function zohoInvoice(env, token) {
  return async (path, body) => {
    const response = await external(hosts(env).api + "/invoice/v3" + path, {
      method: body ? "POST" : "GET", body,
      headers: { authorization: "Zoho-oauthtoken " + token, "X-com-zoho-invoice-organizationid": env.ZOHO_INVOICE_ORG_ID },
    });
    if (response.code !== 0) throw new Error("Zoho Invoice operation failed");
    return response;
  };
}

async function invoice(env, token, job, customer, topup) {
  const api = zohoInvoice(env, token);
  const { DB: db } = env;
  let link = await s(db, "SELECT contact_id FROM zoho_customer_links WHERE tenant_id = ?", job.tenant_id).first();
  if (!link) {
    const key = customer.name + " [" + job.tenant_id + "]";
    const found = await api("/contacts?search_text=" + encodeURIComponent(key));
    const existing = found.contacts?.find((entry) => entry.contact_name === key);
    const contact = existing ?? (await api("/contacts", {
      contact_name: key, company_name: customer.name, contact_type: "customer",
      currency_id: env.ZOHO_EGP_CURRENCY_ID,
      contact_persons: [{ first_name: customer.name, email: customer.email, is_primary_contact: true }],
    })).contact;
    if (!contact?.contact_id || contact.currency_code !== "EGP") throw new Error("Zoho customer currency mismatch");
    await s(db, "INSERT OR IGNORE INTO zoho_customer_links VALUES (?, ?)", job.tenant_id, String(contact.contact_id)).run();
    link = await s(db, "SELECT contact_id FROM zoho_customer_links WHERE tenant_id = ?", job.tenant_id).first();
  }
  const reference = "MAH-" + topup.id;
  const amount = topup.piastres / 100;
  const date = new Date(topup.paid_at * 1000).toISOString().slice(0, 10);
  const listed = await api("/invoices?invoice_number=" + encodeURIComponent(reference));
  const invoice = listed.invoices?.find((entry) => entry.invoice_number === reference) ??
    (await api("/invoices?ignore_auto_number_generation=true", {
      customer_id: link.contact_id, invoice_number: reference, reference_number: topup.id, date,
      line_items: [{ name: PRODUCT + " prepaid credits", quantity: 1, rate: amount }],
    })).invoice;

  if (!invoice?.invoice_id || String(invoice.customer_id) !== link.contact_id ||
      invoice.currency_code !== "EGP" || Number(invoice.total) !== amount) throw new Error("Zoho invoice mismatch");
  const payments = (await api("/invoices/" + encodeURIComponent(invoice.invoice_id) + "/payments")).payments;
  if (!Array.isArray(payments)) throw new Error("Zoho invoice payment history is unavailable");
  if (!payments.some((entry) => entry.reference_number === reference && Number(entry.amount) === amount)) {
    if (Number(invoice.balance) < amount) throw new Error("Zoho invoice has an unmatched payment");
    await api("/customerpayments", {
      customer_id: link.contact_id, payment_mode: "others", reference_number: reference,
      description: topup.provider + " " + topup.provider_payment,
      amount, date, invoices: [{ invoice_id: invoice.invoice_id, amount_applied: amount }],
    });
  }
  return { invoice_number: reference, invoice_id: String(invoice.invoice_id) };
}

async function crm(env, token, customer, interest) {
  const result = await external(hosts(env).api + "/crm/v8/Contacts/upsert", {
    method: "POST", headers: { authorization: "Zoho-oauthtoken " + token },
    body: {
      duplicate_check_fields: ["Email"],
      data: [{ Last_Name: customer.name, Email: customer.email,
        ...(interest && env.ZOHO_CRM_VOICE_FIELD ? { [env.ZOHO_CRM_VOICE_FIELD]: true } : {}),
      }],
    },
  });
  if (result.data?.[0]?.status !== "success") throw new Error("Zoho CRM upsert failed");
  return { contact_id: result.data[0].details.id };
}

function productFor(kind) {
  if (kind === "contact" || kind === "voice-interest") return "crm";
  if (kind === "invoice") return "invoice";
  if (kind === "ticket") return "desk";
  return "mail";
}

async function deliver(env, job) {
  const db = env.DB;
  const customer = await s(db, `SELECT a.email, a.locale, t.name FROM commercial_accounts a
    JOIN tenants t ON t.id = a.tenant_id WHERE a.tenant_id = ?`, job.tenant_id).first();
  const ticket = job.kind === "ticket" ? JSON.parse(job.payload) : null;
  if (fixture(env)) {
    if (job.kind === "invoice") return { invoice_number: "FIXTURE-" + job.payload, fixture: true };
    if (ticket) return { ticket_number: "FIXTURE-" + job.id.slice(-8), fixture: true };
    return { fixture: true };
  }
  const token = await accessToken(env);
  if (job.kind === "contact" || job.kind === "voice-interest") return crm(env, token, customer, job.kind === "voice-interest");
  if (ticket) {
    const response = await external(hosts(env).desk + "/api/v1/tickets", {
      method: "POST", headers: { authorization: "Zoho-oauthtoken " + token, orgId: env.ZOHO_DESK_ORG_ID },
      body: { departmentId: env.ZOHO_DESK_DEPARTMENT_ID, subject: PRODUCT + " · " + ticket.subject,
        description: ticket.message.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
        email: customer.email, contact: { email: customer.email, lastName: customer.name } },
    });
    if (!response.id) throw new Error("Zoho Desk result missing");
    return { ticket_number: response.ticketNumber, ticket_id: response.id };
  }
  const [topupId, refundPiastres] = job.payload.split(":");
  const topup = await s(db, "SELECT * FROM credit_topups WHERE id = ? AND tenant_id = ?", topupId, job.tenant_id).first();
  if (!topup?.paid_at) throw new Error("Confirmed payment required");
  if (job.kind === "invoice") return invoice(env, token, job, customer, topup);
  const ar = customer.locale === "ar";
  const refunded = job.kind === "refund-mail";
  const amount = (refunded ? Number(refundPiastres) : topup.piastres) / 100;
  const subject = refunded ? (ar ? "تم تأكيد رد المبلغ" : "Refund confirmed") :
    (ar ? "تم تأكيد الدفع" : "Top-up confirmed");
  await sendWithToken(env, token, customer.email, PRODUCT + " · " + subject,
    subject + " · EGP " + amount.toFixed(2) + "\n" + env.COMMERCIAL_ORIGIN + "/account");
  return { sent: true };
}

export async function reconcileJobs(env) {
  const db = env.DB;
  const timestamp = now();
  await s(db, `UPDATE commercial_jobs SET state = CASE WHEN kind = 'ticket' THEN 'review' ELSE 'ready' END
    WHERE state = 'running' AND available_at < ?`, timestamp).run();
  const { results } = await s(db, `SELECT * FROM commercial_jobs WHERE state = 'ready' AND available_at <= ?
    ORDER BY available_at, id LIMIT 30`, timestamp).all();
  let processed = 0;
  for (const row of results) {
    if (processed >= 4) break;
    if (!zohoReady(env, productFor(row.kind))) {
      await s(db, "UPDATE commercial_jobs SET available_at = ? WHERE id = ? AND state = 'ready'",
        timestamp + 300, row.id).run();
      continue;
    }
    const job = await s(db, `UPDATE commercial_jobs SET state = 'running', attempts = attempts + 1, available_at = ?
      WHERE id = ? AND state = 'ready' AND available_at <= ?
      AND (kind <> 'invoice' OR NOT EXISTS (SELECT 1 FROM commercial_jobs j
        WHERE j.tenant_id = commercial_jobs.tenant_id AND j.kind = 'invoice' AND j.state = 'running'))
      RETURNING *`, now() + 180, row.id, timestamp).first();
    if (!job) continue;
    processed += 1;
    try {
      const result = await deliver(env, job);
      await s(db, "UPDATE commercial_jobs SET state = 'done', result = ? WHERE id = ? AND attempts = ? AND state = 'running'",
        JSON.stringify(result), job.id, job.attempts).run();
    } catch {
      const state = job.kind === "ticket" || job.attempts >= 8 ? "review" : "ready";
      await s(db, "UPDATE commercial_jobs SET state = ?, available_at = ? WHERE id = ? AND attempts = ? AND state = 'running'",
        state, now() + Math.min(3600, 60 * 2 ** job.attempts), job.id, job.attempts).run();
    }
  }
  return processed;
}

export async function invoicePdf(env, account, topupId) {
  const row = await s(env.DB, `SELECT result FROM commercial_jobs
    WHERE id = ? AND tenant_id = ? AND kind = 'invoice' AND state = 'done'`, "invoice:" + topupId, account.id).first();
  const invoiceId = row && JSON.parse(row.result).invoice_id;
  if (!invoiceId || !zohoReady(env, "invoice")) return new Response(null, { status: 404 });
  const token = await accessToken(env);
  const response = await fetch(hosts(env).api + "/invoice/v3/invoices/pdf?invoice_ids=" + encodeURIComponent(invoiceId), {
    headers: { accept: "application/pdf", authorization: "Zoho-oauthtoken " + token,
      "X-com-zoho-invoice-organizationid": env.ZOHO_INVOICE_ORG_ID },
    redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
    return new Response(null, { status: 502 });
  }
  return new Response(response.body, { headers: {
    "content-type": "application/pdf", "content-disposition": "attachment; filename=\"mizan-" + topupId + ".pdf\"",
    "x-content-type-options": "nosniff", "cache-control": "no-store",
  } });
}
