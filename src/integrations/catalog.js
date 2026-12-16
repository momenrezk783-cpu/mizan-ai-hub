// Canonical external-integration catalog.
//
// One source of truth for the apps Mizan can connect across the Composio adapter, the local
// development adapter, the account connections route, the marketplace UI and the setup docs.
// Each entry declares the provider toolkit slug, auth type, the narrowest known OAuth/API
// scopes for reads and writes, and the concrete operations allowed in each direction.
//
// The catalog is metadata and policy only: it never reads credentials, env vars or tenant
// identity. Provider adapters bind a connection to a tenant separately, so catalog identity
// can never be used as tenant identity.

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) freeze(entry);
  }
  return value;
}

const RAW = {
  gmail: {
    name: "Gmail",
    toolkit: "gmail",
    aliases: [],
    auth: "oauth2",
    category: "email",
    scopes: {
      read: ["gmail.readonly", "userinfo.email"],
      write: ["gmail.send", "gmail.compose", "userinfo.email"],
    },
    operations: {
      read: ["GMAIL_GET_PROFILE", "GMAIL_FETCH_EMAILS"],
      write: ["GMAIL_SEND_EMAIL", "GMAIL_CREATE_EMAIL_DRAFT"],
    },
    scopeNotes: ["Request gmail.readonly for lookup; add gmail.send or gmail.compose only for actions."],
  },
  googlesheets: {
    name: "Google Sheets",
    toolkit: "googlesheets",
    aliases: [],
    auth: "oauth2",
    category: "productivity",
    scopes: {
      read: ["spreadsheets.readonly", "drive.metadata.readonly", "userinfo.email"],
      write: ["spreadsheets", "drive.file", "userinfo.email"],
    },
    operations: {
      read: ["GOOGLESHEETS_GET_SPREADSHEET_INFO", "GOOGLESHEETS_VALUES_GET"],
      write: ["GOOGLESHEETS_VALUES_UPDATE", "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND"],
    },
    scopeNotes: ["Writes use drive.file so the app only reaches files it creates or opens."],
  },
  googledrive: {
    name: "Google Drive",
    toolkit: "googledrive",
    aliases: [],
    auth: "oauth2",
    category: "storage",
    scopes: {
      read: ["drive.metadata.readonly", "userinfo.email"],
      write: ["drive.file", "userinfo.email"],
    },
    operations: {
      read: ["GOOGLEDRIVE_FIND_FILE", "GOOGLEDRIVE_LIST_FILES"],
      write: ["GOOGLEDRIVE_CREATE_FILE", "GOOGLEDRIVE_UPLOAD_FILE"],
    },
    scopeNotes: ["Reads request metadata only; writes are limited to app-created or app-opened files."],
  },
  github: {
    name: "GitHub",
    toolkit: "github",
    aliases: [],
    auth: "oauth2",
    category: "developer",
    scopes: {
      read: ["read:user", "public_repo", "repo:status", "read:org"],
      write: ["repo", "user"],
    },
    operations: {
      read: ["GITHUB_GET_THE_AUTHENTICATED_USER", "GITHUB_GET_A_REPOSITORY", "GITHUB_LIST_REPOSITORY_ISSUES"],
      write: ["GITHUB_CREATE_AN_ISSUE", "GITHUB_CREATE_AN_ISSUE_COMMENT", "GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS"],
    },
    scopeNotes: [
      "Do not request gist, notifications, project, workflow or codespace unless a specific workflow needs them.",
      "Reading private repositories still requires repo; public reads stay on public_repo.",
    ],
  },
  telegram: {
    name: "Telegram",
    toolkit: "telegram",
    aliases: [],
    auth: "api_key",
    category: "messaging",
    scopes: { read: [], write: [] },
    operations: {
      read: ["TELEGRAM_GET_ME", "TELEGRAM_GET_CHAT_HISTORY", "TELEGRAM_GET_CHAT_MEMBERS_COUNT"],
      write: ["TELEGRAM_SEND_MESSAGE"],
    },
    scopeNotes: ["Telegram bots authenticate with a BotFather token; there are no OAuth scopes."],
  },
  whatsapp: {
    name: "WhatsApp Business",
    toolkit: "whatsapp",
    aliases: [],
    auth: "oauth2_or_api_key",
    category: "messaging",
    scopes: {
      read: ["whatsapp_business_management"],
      write: ["whatsapp_business_messaging"],
    },
    operations: {
      read: ["WHATSAPP_GET_BUSINESS_PROFILE", "WHATSAPP_GET_MESSAGE_TEMPLATES"],
      write: ["WHATSAPP_SEND_MESSAGE", "WHATSAPP_SEND_TEMPLATE_MESSAGE"],
    },
    scopeNotes: [
      "WhatsApp Business accounts only; Meta app permissions and App Review are required for business messaging.",
    ],
  },
  facebook: {
    name: "Facebook / Messenger",
    toolkit: "facebook",
    aliases: [],
    auth: "oauth2",
    category: "social",
    scopes: {
      read: ["public_profile", "email", "pages_show_list", "pages_read_engagement", "pages_read_user_content", "read_insights"],
      write: ["pages_manage_posts", "pages_manage_engagement", "pages_manage_metadata", "pages_messaging"],
    },
    operations: {
      read: ["FACEBOOK_GET_CURRENT_USER", "FACEBOOK_GET_PAGE_DETAILS", "FACEBOOK_GET_PAGE_CONVERSATIONS"],
      write: ["FACEBOOK_SEND_MESSAGE", "FACEBOOK_CREATE_POST"],
    },
    scopeNotes: ["Most Page permissions require Meta App Review before non-app-role users can grant them."],
  },
  instagram: {
    name: "Instagram",
    toolkit: "instagram",
    aliases: [],
    auth: "oauth2",
    category: "social",
    scopes: {
      read: ["instagram_basic", "instagram_manage_insights", "pages_read_engagement"],
      write: ["instagram_content_publish", "instagram_manage_messages"],
    },
    operations: {
      read: ["INSTAGRAM_GET_USER_INFO", "INSTAGRAM_GET_CONVERSATION", "INSTAGRAM_LIST_ALL_CONVERSATIONS"],
      write: ["INSTAGRAM_SEND_TEXT_MESSAGE"],
    },
    scopeNotes: ["Instagram Business accounts via Meta; App Review is required for messaging and publishing."],
  },
  zohocrm: {
    name: "Zoho CRM",
    toolkit: "zoho",
    aliases: ["zoho-crm"],
    auth: "oauth2",
    category: "crm",
    scopes: {
      read: ["ZohoCRM.modules.READ", "ZohoCRM.users.READ"],
      write: ["ZohoCRM.modules.CREATE", "ZohoCRM.modules.UPDATE"],
    },
    operations: {
      read: ["ZOHO_GET_PROFILE", "ZOHO_SEARCH_CONTACTS", "ZOHO_GET_RECORD"],
      write: ["ZOHO_CREATE_CONTACT", "ZOHO_UPSERT_RECORDS"],
    },
    scopeNotes: [
      "Do not use the broad defaults ZohoCRM.modules.ALL, ZohoCRM.settings.ALL or ZohoCRM.users.ALL.",
    ],
  },
  zohodesk: {
    name: "Zoho Desk",
    toolkit: "zoho_desk",
    aliases: ["zoho-desk"],
    auth: "oauth2",
    category: "support",
    scopes: {
      read: ["Desk.basic.READ", "Desk.contacts.READ", "Desk.search.READ"],
      write: ["Desk.tickets.CREATE", "Desk.tickets.UPDATE", "Desk.contacts.CREATE"],
    },
    operations: {
      read: ["ZOHO_DESK_LIST_TICKETS", "ZOHO_DESK_GET_TICKET"],
      write: ["ZOHO_DESK_CREATE_TICKET", "ZOHO_DESK_UPDATE_TICKET"],
    },
    scopeNotes: ["Replace the broad Desk.tickets.ALL and Desk.settings.ALL defaults with read or ticket scopes."],
  },
  zohobookings: {
    name: "Zoho Bookings",
    toolkit: "zoho_bookings",
    aliases: ["zoho-bookings"],
    auth: "oauth2",
    category: "scheduling",
    readOnly: true,
    scopes: {
      read: ["zohobookings.data.CREATE"],
      write: [],
    },
    operations: {
      read: [
        "ZOHO_BOOKINGS_GET_APPOINTMENT",
        "ZOHO_BOOKINGS_LIST_APPOINTMENTS",
        "ZOHO_BOOKINGS_LIST_AVAILABLE_SLOTS",
        "ZOHO_BOOKINGS_LIST_DATE_OVERRIDES",
        "ZOHO_BOOKINGS_LIST_RESOURCES",
        "ZOHO_BOOKINGS_LIST_SERVICES",
        "ZOHO_BOOKINGS_LIST_STAFF",
        "ZOHO_BOOKINGS_LIST_WORKSPACES",
      ],
      write: [],
    },
    // Known provider write tools are classified explicitly so policy can report "write"
    // even though the app is read-only. Unknown tools are denied too (fail closed).
    blockedOperations: [
      "ZOHO_BOOKINGS_CREATE_APPOINTMENT",
      "ZOHO_BOOKINGS_UPDATE_APPOINTMENT",
      "ZOHO_BOOKINGS_CANCEL_APPOINTMENT",
      "ZOHO_BOOKINGS_RESCHEDULE_APPOINTMENT",
      "ZOHO_BOOKINGS_CREATE_SERVICE",
      "ZOHO_BOOKINGS_UPDATE_SERVICE",
      "ZOHO_BOOKINGS_DELETE_SERVICE",
      "ZOHO_BOOKINGS_CREATE_STAFF",
      "ZOHO_BOOKINGS_UPDATE_STAFF",
      "ZOHO_BOOKINGS_DELETE_STAFF",
      "ZOHO_BOOKINGS_CREATE_WORKSPACE",
      "ZOHO_BOOKINGS_UPDATE_WORKSPACE",
      "ZOHO_BOOKINGS_CREATE_RESOURCE",
      "ZOHO_BOOKINGS_UPDATE_RESOURCE",
      "ZOHO_BOOKINGS_DELETE_RESOURCE",
      "ZOHO_BOOKINGS_CREATE_DATE_OVERRIDE",
      "ZOHO_BOOKINGS_UPDATE_DATE_OVERRIDE",
      "ZOHO_BOOKINGS_DELETE_DATE_OVERRIDE",
    ],
    scopeNotes: [
      "Zoho Bookings currently documents one data scope (zohobookings.data.CREATE). Mizan connects read-only at the operation allowlist and blocks every write tool.",
    ],
  },
  zohobooks: {
    name: "Zoho Books",
    toolkit: "zoho_books",
    aliases: ["zoho-books"],
    auth: "oauth2",
    category: "finance",
    scopes: {
      read: ["ZohoBooks.invoices.READ", "ZohoBooks.contacts.READ", "ZohoBooks.settings.READ"],
      write: ["ZohoBooks.invoices.CREATE", "ZohoBooks.customerpayments.CREATE"],
    },
    operations: {
      read: ["ZOHO_BOOKS_LIST_INVOICES", "ZOHO_BOOKS_GET_INVOICE", "ZOHO_BOOKS_LIST_CONTACTS", "ZOHO_BOOKS_LIST_ORGANIZATIONS"],
      write: ["ZOHO_BOOKS_CREATE_INVOICE", "ZOHO_BOOKS_CREATE_CUSTOMER_PAYMENT"],
    },
    scopeNotes: ["Financial writes require both a tenant grant and an explicit approval in the capability layer."],
  },
  zohobilling: {
    name: "Zoho Billing",
    toolkit: "zoho_billing",
    aliases: ["zoho-billing"],
    auth: "oauth2",
    category: "finance",
    scopes: {
      read: ["ZohoSubscriptions.subscriptions.READ", "ZohoSubscriptions.invoices.READ", "ZohoSubscriptions.customers.READ", "ZohoSubscriptions.plans.READ"],
      write: ["ZohoSubscriptions.subscriptions.UPDATE"],
    },
    operations: {
      read: ["ZOHO_BILLING_LIST_SUBSCRIPTIONS", "ZOHO_BILLING_GET_SUBSCRIPTION", "ZOHO_BILLING_LIST_INVOICES", "ZOHO_BILLING_LIST_CUSTOMERS", "ZOHO_BILLING_LIST_PLANS"],
      write: ["ZOHO_BILLING_CANCEL_SUBSCRIPTION"],
    },
    scopeNotes: ["Billing scopes are separate from Zoho Books; do not use broad ZohoSubscriptions.modules.ALL."],
  },
  zohomail: {
    name: "Zoho Mail",
    toolkit: "zoho_mail",
    aliases: ["zoho-mail"],
    auth: "oauth2",
    category: "email",
    scopes: {
      read: ["ZohoMail.accounts.READ", "ZohoMail.messages.READ"],
      write: ["ZohoMail.messages.CREATE"],
    },
    operations: {
      read: ["ZOHO_MAIL_ACCOUNTS_LIST_ACCOUNTS", "ZOHO_MAIL_MESSAGES_LIST_EMAILS", "ZOHO_MAIL_MESSAGES_GET_MESSAGE_CONTENT"],
      write: ["ZOHO_MAIL_MESSAGES_SEND_EMAIL", "ZOHO_MAIL_MESSAGES_CREATE_DRAFT"],
    },
    scopeNotes: ["Sending mail is outbound communication and needs a grant plus approval."],
  },
};

export const INTEGRATION_CATALOG = freeze(Object.fromEntries(
  Object.entries(RAW).map(([id, app]) => [id, freeze({
    id,
    ...app,
    readOnly: app.readOnly === true,
    aliases: app.aliases ?? [],
    blockedOperations: app.blockedOperations ?? [],
    scopeNotes: app.scopeNotes ?? [],
  })]),
));

export const INTEGRATION_APPS = freeze(Object.keys(INTEGRATION_CATALOG));
export const INTEGRATION_LIST = freeze(INTEGRATION_APPS.map((id) => INTEGRATION_CATALOG[id]));

const LOOKUP = new Map();
for (const app of INTEGRATION_LIST) {
  for (const key of [app.id, app.toolkit, ...app.aliases]) {
    const normalized = key.toLowerCase();
    const existing = LOOKUP.get(normalized);
    if (existing && existing !== app.id) {
      throw new TypeError(`integration catalog key "${key}" maps to both "${existing}" and "${app.id}"`);
    }
    LOOKUP.set(normalized, app.id);
  }
}

/** Returns the canonical app id for an id, toolkit slug or alias, or null. */
export function canonicalAppId(value) {
  if (typeof value !== "string") return null;
  return LOOKUP.get(value.trim().toLowerCase()) ?? null;
}

export function appById(id) {
  return typeof id === "string" && Object.hasOwn(INTEGRATION_CATALOG, id)
    ? INTEGRATION_CATALOG[id] : null;
}

export function appForToolkit(slug) {
  return canonicalAppId(slug);
}

/** Classifies a tool against the canonical operations: "read", "write" or "unknown". */
export function operationEffect(appId, toolSlug) {
  const app = appById(appId);
  if (!app || typeof toolSlug !== "string") return "unknown";
  if (app.operations.read.includes(toolSlug)) return "read";
  if (app.operations.write.includes(toolSlug)) return "write";
  if (app.blockedOperations.includes(toolSlug)) return "write";
  return "unknown";
}

/** Fail-closed policy check: unknown operations and read-only app writes are denied. */
export function isToolAllowed(appId, toolSlug) {
  const app = appById(appId);
  if (!app) return false;
  const effect = operationEffect(appId, toolSlug);
  if (effect === "unknown") return false;
  if (app.readOnly) return effect === "read";
  return true;
}

/** Finds the canonical app that owns a tool slug, or null when no app declares it. */
export function appForTool(toolSlug) {
  if (typeof toolSlug !== "string") return null;
  for (const app of INTEGRATION_LIST) {
    if (operationEffect(app.id, toolSlug) !== "unknown") return app.id;
  }
  return null;
}
