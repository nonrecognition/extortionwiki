# Extortion

Production static threat-intelligence archive for `extortion.pw`, built with Astro, TypeScript, compact vanilla CSS, Zod, and Pagefind. The interface is intentionally document-oriented: system fonts, bordered tables, ordinary links, and no external UI or font dependencies.

## Interface architecture

The interface follows a modern public-knowledge archive model: a full-width header, a 220px desktop navigation column, an elastic document or collection column, and an optional 280px metadata rail. The working area is capped at 1800px so 1440px and 1920px displays remain fully used without creating an application shell.

Article hierarchy, page tools, tables of contents, category indexes, system typography, and infobox-style metadata follow contemporary encyclopedia principles. Collection search, record listings, source formats, snapshot information, and item navigation follow digital-library principles. The implementation is original and does not use third-party branding or assets.

At 1440px and below the optional metadata rail moves below the main document to protect transcript width. At 1024px and below the desktop sidebar becomes a semantic disclosure menu. Tables remain tables and scroll horizontally on small screens.

## Data source

The build first looks for `data/ransomchats/chat_index.json`. In this upstream dataset checkout it falls back to the root `chat_index.json`. Dataset files are read during the build and are never modified or copied into the public output.

## Development

Requires Node.js 20 or newer.

```sh
npm install
npm run dev
```

## Production validation and build

```sh
npm run check
npm run build
```

The production script runs `astro check`, generates the static Astro site, then creates the Pagefind index in `dist/pagefind`.

The generated routes include the archive home, alphabetical actor directory, complete record index, actor records, transcript documents, Pagefind search, methodology, dataset attribution, legal notice, sitemap, and 404 document.

## Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- Node version: `20` or newer

The checked-in `wrangler.toml`, `_headers`, and static output are compatible with Cloudflare Pages deployment.
