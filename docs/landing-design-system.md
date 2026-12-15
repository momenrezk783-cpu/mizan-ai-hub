# Mizan AI Hub landing page: design system

The public home page in managed mode is rendered by `src/web/landing.js`. It is a
server-rendered document with a small progressive-enhancement script and no dependencies.

## Concept

**The Workbench.** The page treats AI Hub as an operating surface, not a chatbot: a request
enters, a route and limits are resolved, a model answers, a governed tool may run, and a
receipt remains. The visual language is technical-editorial: precise rules, numbered
sections, mono labels, warm brass against near-black green, and a mint signal reserved for
verified or live states.

The page borrows TypeUI's discipline - demonstrate the product, keep one visual system,
make each section earn its place - without borrowing its layout, palette, type or copy.

## Principles

1. **Show the interface, not an adjective.** Every section contains a route, a field name,
   a status or a limit from the repository.
2. **Availability is part of the claim.** A feature carries one of: Available, Early access,
   Per configuration, Limited, Planned, Not available.
3. **Honesty is a design element.** Boundaries and "not claimed" rows are styled with the
   same care as capabilities.
4. **One system.** Brass is the brand accent, mint is a state signal, red is reserved for
   gated or not-available states.
5. **Arabic is not a translation layer.** Layout uses logical properties; the Arabic copy is
   written for the product, not transliterated from English.

## Tokens

Defined on `.mz` in `src/web/landing.js`.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#080b0a` | Page |
| `--surface` | `#0f1412` | Cards, tables |
| `--surface-2` | `#141b17` | Raised panels, hover |
| `--line` | `#23302a` | Default border |
| `--line-strong` | `#34443b` | Emphasis border |
| `--ink` | `#f1f4ef` | Primary text |
| `--muted` | `#a0aea6` | Body text |
| `--faint` | `#6f7d75` | Notes, labels |
| `--brass` | `#d9a14b` | Brand accent, primary action |
| `--mint` | `#8ad8b8` | Live/verified signal |
| `--danger` | `#e08a7c` | Gated/not-available |
| `--r-sm/md/lg` | `4px / 8px / 14px` | Corners |

Type: the platform sans stack, with a mono stack for paths, labels and code. English
display type uses tight tracking; Arabic resets tracking to zero and opens line-height.
Spacing: a 4px base, section rhythm of 92px desktop / 68px mobile, 1180px content width.

## Components

- `mz-nav` - sticky, blurred bar; mobile disclosure with `aria-expanded`.
- `mz-btn` - primary (brass), ghost (outline), small.
- `mz-badge` - availability state; one vocabulary across cards and tables.
- `mz-section-head` - numbered index, title and lead; the number is the section's anchor id.
- `mz-workbench` - illustrative request path with request chips, trace and a disclosure
  caption. It is a diagram, not a fake screenshot.
- `mz-demo` / `mz-tabs` / `mz-panel` - accessible tabs, keyboard arrows, Home/End.
- `mz-code` - method/path bar, copy control, LTR code even in RTL.
- `mz-caps` - one-pixel-gap capability grid; each card carries a state.
- `mz-arch` - models / Mizan / tools-and-integrations columns, then surfaces.
- `mz-case` - audience, concrete flow and the real paths involved.
- `mz-endpoints` - method, path and plain-language purpose.
- `mz-trust` - three commitments plus a claim/state table.
- `mz-final` - single conversion block.
- `mz-footer` - product, developer, company and contact links.

## Content rules

- Only capabilities found in the repository are named. Provider names are resources, never
  customers or partners.
- No invented customers, logos, testimonials, percentages, uptime, latency or savings.
- Planned and gated items appear under **Current boundaries**, not as products.
- The page links only to routes that exist: `/account`, `/docs`, `/marketplace`,
  `/website-intelligence`, `/sovereignty`, `/visibility`, `/v1/services`, `/v1/catalog`,
  `/v1/status`, `/openapi.json`, `/.well-known/api-catalog`, `/auth.md`.
- Privacy and Terms link to the central documents on AI Hub (`/privacy`, `/terms`).

## Languages and direction

- English is the default; `?lang=ar` switches to Arabic on the same path.
- The document sets `lang` and `dir` at the root. Components use logical properties
  (`margin-inline`, `border-inline-start`, `inset-inline`).
- Code, paths and identifiers stay `dir="ltr"` inside the RTL page.
- The language switch is a link to `?lang=...`, so it preserves the current path.

## Accessibility

- One `h1`; section headings are linked by `aria-labelledby`.
- Skip link, visible focus ring, semantic landmarks.
- Tabs use `role=tablist/tab/tabpanel`, `aria-selected`, `aria-controls` and roving
  `tabindex`; arrow keys, Home and End work.
- Status uses `role=status` with `aria-live=polite`; a failed fetch says so instead of
  showing a false state.
- Decorative marks are `aria-hidden`.
- Motion is limited to hover transitions and is disabled under `prefers-reduced-motion`.

## Excluded from marketing

- Managed MCP gateway (planned, not sold).
- BYOC, customer-managed keys and customer-hosted execution (enterprise-gated or not
  implemented).
- Streaming, multiple choices and OpenAI-style `tools`/`functions` (only single-choice,
  non-streaming text chat is supported).
- Automated account deletion or export (not implemented).
- Browser verification in Website Intelligence (unavailable).
- Per-operator admin roles and support grants on every admin route (open item).
- Any certification, zero-access guarantee or air-gapped claim.

## Preview and test

```bash
npm run verify          # module graph + 403 tests
npm run preview         # local fixture runtime (see the runbook if the probe is unavailable)
```

The inline app preview can show `http://127.0.0.1:8787/` and `/?lang=ar`. In this environment
no headless browser or ADB bridge was available, so no PNG screenshots were captured; the
HTML documents can be rendered from `landingPage({ ar, baseUrl })`.
