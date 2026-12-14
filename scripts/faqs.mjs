#!/usr/bin/env node
// Renders the FAQ blocks on service pages from scripts/faqs.json.
// For each page it writes the visible FAQ between <!-- faq:start --> and <!-- faq:end -->,
// and replaces the FAQPage node in the page's JSON-LD @graph so the two always match.
// Usage: node scripts/faqs.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/faqs.json'), 'utf8'));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const changed = [];
for (const [file, page] of Object.entries(data.pages)) {
  const p = path.join(ROOT, file);
  let html = fs.readFileSync(p, 'utf8');
  const before = html;

  const block = `    <section class="section-paper section-tight faq-block" aria-labelledby="faq-h">
      <div class="container">
        <div class="g-wrap">
          <h2 class="h2" id="faq-h">${esc(page.heading)}</h2>
          <div class="g-faq">
${page.items.map((f) => `            <details><summary>${esc(f.q)}</summary><div><p>${f.a}</p></div></details>`).join('\n')}
          </div>
        </div>
      </div>
    </section>`;
  const region = /(<!-- faq:start -->)[\s\S]*?(<!-- faq:end -->)/;
  if (!region.test(html)) throw new Error(`${file}: missing <!-- faq:start/end --> markers`);
  html = html.replace(region, `$1\n${block}\n    $2`);

  const ld = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/;
  const m = html.match(ld);
  if (!m) throw new Error(`${file}: no JSON-LD block`);
  const json = JSON.parse(m[2]);
  const graph = json['@graph'] || [json];
  const filtered = graph.filter((n) => n['@type'] !== 'FAQPage');
  filtered.push({
    '@type': 'FAQPage',
    '@id': `${page.url}#faq`,
    mainEntity: page.items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: plain(f.a) } })),
  });
  const out = { '@context': 'https://schema.org', '@graph': filtered };
  html = html.replace(ld, `$1\n${JSON.stringify(out, null, 2)}\n  $3`);

  if (html !== before) { fs.writeFileSync(p, html); changed.push(file); }
}

// Keep sitemap lastmod honest for pages that changed.
if (changed.length) {
  const sp = path.join(ROOT, 'sitemap.xml');
  let xml = fs.readFileSync(sp, 'utf8');
  for (const file of changed) {
    const loc = data.pages[file].url.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    xml = xml.replace(new RegExp(`(<loc>${loc}</loc>\\s*<lastmod>)[^<]+`), `$1${today}`);
  }
  fs.writeFileSync(sp, xml);
}
console.log(changed.length ? `FAQs updated: ${changed.join(', ')}` : 'FAQs unchanged.');
