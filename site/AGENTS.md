# AGENTS.md — Awesome Canada

A curated, link-checked directory of official Canadian government tools, maps, open data
and civic resources. Canonical URL: https://awesome-canada.ca/

This file is for agents and automated clients. Humans should start at
https://awesome-canada.ca/ or https://awesome-canada.ca/browse/.

## Prefer structured data over scraping

The directory is client-rendered. Do not scrape the HTML for entries; use these instead:

| Resource | URL | Notes |
|---|---|---|
| Catalogue (JSON) | https://awesome-canada.ca/data/resources.json | array of every entry |
| LLM index | https://awesome-canada.ca/llms.txt | overview, categories, counts |
| Full catalogue (Markdown) | https://awesome-canada.ca/llms-full.txt | grouped by category |
| Markdown home | https://awesome-canada.ca/index.md | summary + query contract |
| Markdown by category | https://awesome-canada.ca/browse/<category>.md | e.g. `/browse/transit.md` |
| Sitemap | https://awesome-canada.ca/sitemap.xml | crawlable HTML pages |
| Robots | https://awesome-canada.ca/robots.txt | AI crawlers explicitly allowed |

`data/resources.json` entry shape:

```json
{
  "name": "…",
  "url": "https://…",
  "jurisdiction": "Canada | Ontario | Toronto | …",
  "level": "Federal | Provincial | Regional | Municipal | Agency | Crown Corp",
  "category": "transit | health | taxes | …",
  "type": "free-text format label",
  "description": "one sentence",
  "tags": ["…"],
  "dateAdded": "YYYY-MM-DD",
  "kind": "website | data | map | tool | documents | api"
}
```

## Query contract (HTML directory)

Every view is deep-linkable. Multi-select filters use `|` as the separator.

| Param | Values | Example |
|---|---|---|
| `q` | free text, substring over name/description/tags | `?q=property+tax` |
| `kind` | `website`, `data`, `map`, `tool`, `documents`, `api` | `?kind=data|map` |
| `level` | `Federal`, `Provincial`, `Regional`, `Municipal`, `Agency`, `Crown Corp` | `?level=Federal` |
| `cat` | category id from `llms.txt` | `?cat=transit` |
| `region` | jurisdiction name | `?region=Ontario` |
| `sort` | `random` (default), `name-asc`, `name-desc`, `jurisdiction-asc`, `category-asc`, `date-desc`, `likes-hour`, `likes-day`, `likes-month`, `likes-all` | `?sort=name-asc` |
| `view` | `grid` (default) or `table` | `?view=table` |
| `page` | 1-based page of 24 results | `?page=3` |

Example: `https://awesome-canada.ca/?q=flood&level=Provincial&sort=name-asc`

## Etiquette

- No API key, no authentication, no account. The JSON file is a static asset.
- Cache `data/resources.json` for its `max-age` (1 hour); do not refetch per request.
- Keep automated fetches at or below 1 request/second per client and send a descriptive
  `User-Agent`.
- Prefer `data/resources.json` over crawling; prefer `/browse/<category>.md` over scraping
  category HTML.
- Entries are links to official government or public-interest sources. Verify details at the
  destination; this directory does not mirror their content.

## Attribution and licence

Catalogue data is MIT-licensed (https://github.com/wra-sol/awesome-canada/blob/master/LICENSE).
Attribute as “Awesome Canada (awesome-canada.ca)”. Individual destinations keep their own
terms and copyright.

## Contributing and corrections

- Submit a resource: https://awesome-canada.ca/submit.html
- Report a broken or changed link: https://awesome-canada.ca/report.html
- Or open an issue: https://github.com/wra-sol/awesome-canada/issues

Links are checked daily; a resource can disappear or change between checks. No warranty is
given for third-party destinations.

## Security

Report vulnerabilities via https://awesome-canada.ca/.well-known/security.txt. Do not exploit
the site or its forms beyond proving a reportable issue.
