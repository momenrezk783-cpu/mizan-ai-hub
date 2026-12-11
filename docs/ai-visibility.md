# AI Visibility for the public API Gate

This workstream changes only public discovery and response representations.

- The Worker serves `/robots.txt`, `/sitemap.xml`, and the proposed `/llms.txt` format without request-specific data. Robots is an opt-out convention, not access control: existing server authorization remains authoritative.
- Public HTML pages are explicitly listed; any unlisted URL is disallowed in robots without enumerating private routes. Public search and reference are permitted; training is not authorized by the declared content signals. Bot behavior still depends on the crawler honoring its directives.
- On allowlisted public pages, an anonymous request must explicitly prefer `text/markdown`. Requests with cookies or authorization retain the original route behavior. Public negotiated responses use `Vary: Accept` and `private, no-store` to avoid mixed document formats at a shared edge, even if an intermediary ignores Vary. Unsupported/private paths are never converted.
- English and Arabic canonical URLs are published as HTTP Link metadata with hreflang; the sitemap includes reciprocal alternates only where the public page already supports both languages. Production canonical URLs are fixed and do not reflect the request Host.
- No authentication, inference availability, provider permissions, checkout, registry, infrastructure or commercial architecture changed.

References: [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309), [RFC 9110 content negotiation](https://www.rfc-editor.org/rfc/rfc9110.html#name-content-negotiation), [RFC 8288](https://www.rfc-editor.org/rfc/rfc8288), [Sitemap protocol](https://www.sitemaps.org/protocol.html), [Cloudflare Content Signals](https://developers.cloudflare.com/ai-crawl-control/features/content-signals/), [llms.txt proposal](https://llmstxt.org/).

After separately authorized deployment, verify using real anonymous requests to the production hostname. Check that zone-level managed robots or Markdown features do not replace the origin policy, run the Cloudflare scan, and verify that HTML and Markdown responses cannot be shared across cached representations. Repository tests cannot attest to live Cloudflare configuration.
