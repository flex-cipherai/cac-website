#!/usr/bin/env node
// Builds and releases the guides.
//
// Sources live in guides-src/<slug>.html: a JSON front matter block inside an
// HTML comment, followed by the article body. A guide goes live on the date in
// its "publish" field (Africa/Nairobi). Each run:
//   - renders every published guide to guides/<slug>.html and the hub to guides/index.html
//   - refreshes the marked regions in service pages, sitemap.xml, llms.txt and _redirects
//     so they link only to guides that are live
// Unpublished guides are never written to the served folders.
//
// Usage: node scripts/guides.mjs [--today=YYYY-MM-DD]
// Runs daily from .github/workflows/release-guides.yml.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://sdfmgroup.com';
const SRC = path.join(ROOT, 'guides-src');
const OUT = path.join(ROOT, 'guides');

const AUTHOR = {
  name: 'Flex Kipkoech',
  role: 'Founder, SDFM Group',
  bio: 'Flex has spent three years building operations systems for service firms: lead handling, onboarding, billing and reporting for consultancies, agencies and professional practices.',
  initials: 'FK',
};

// Service pages that can list guides, with the label used in their guides block.
const SERVICE_PAGES = {
  'index': { file: 'index.html', url: '/' },
  'ai-gap-check': { file: 'ai-gap-check.html', url: '/ai-gap-check' },
  'custom-builds': { file: 'custom-builds.html', url: '/custom-builds' },
  'industry-solutions': { file: 'industry-solutions.html', url: '/industry-solutions' },
  'sample-report': { file: 'sample-report.html', url: '/sample-report' },
  'case-summaries': { file: 'case-summaries.html', url: '/case-summaries' },
};

const argToday = process.argv.find((a) => a.startsWith('--today='));
const TODAY = argToday ? argToday.slice(8) : new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (s) => String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const fmtDate = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const read = (p) => fs.readFileSync(p, 'utf8');
const changed = new Set();
function write(rel, content) {
  const p = path.join(ROOT, rel);
  if (fs.existsSync(p) && read(p) === content) return;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  changed.add(rel.replace(/\\/g, '/'));
}
function replaceRegion(text, name, inner, file) {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(text)) throw new Error(`${file}: missing <!-- ${name}:start/end --> markers`);
  return text.replace(re, `$1\n${inner}\n$2`);
}
const arrow = '<svg class="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

// ---------- load sources ----------
const guides = fs.readdirSync(SRC).filter((f) => f.endsWith('.html')).map((f) => {
  const raw = read(path.join(SRC, f));
  const m = raw.match(/^<!--\s*([\s\S]*?)\s*-->\s*([\s\S]*)$/);
  if (!m) throw new Error(`${f}: no front matter`);
  let fm;
  try { fm = JSON.parse(m[1]); } catch (e) { throw new Error(`${f}: bad front matter JSON: ${e.message}`); }
  fm.slug = f.replace(/\.html$/, '');
  fm.body = m[2].trim();
  fm.url = `/guides/${fm.slug}`;
  fm.live = fm.publish <= TODAY;
  fm.updated = fm.updated && fm.updated <= TODAY ? fm.updated : fm.publish;
  for (const k of ['title', 'h1', 'description', 'lead', 'publish', 'short', 'summary']) if (!fm[k]) throw new Error(`${f}: missing "${k}"`);
  return fm;
}).sort((a, b) => (a.kind === 'pillar' ? -1 : b.kind === 'pillar' ? 1 : a.publish.localeCompare(b.publish) || a.order - b.order));

const bySlug = Object.fromEntries(guides.map((g) => [g.slug, g]));
const pillar = guides.find((g) => g.kind === 'pillar');
const live = guides.filter((g) => g.live);
const liveArticles = live.filter((g) => g.kind !== 'pillar');

// ---------- body tokens ----------
// [[slug|anchor]]  link to a guide if it is live, otherwise plain text
// {{more:slug}}    "read the full guide" line (pillar)
// {{cta}}          scoper call to action
function expand(body, self) {
  return body
    .replace(/\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g, (_, slug, text) => {
      const g = bySlug[slug];
      if (!g) throw new Error(`${self.slug}: link to unknown guide "${slug}"`);
      return g.live ? `<a href="${g.url}">${text}</a>` : text;
    })
    .replace(/\{\{more:([a-z0-9-]+)\}\}/g, (_, slug) => {
      const g = bySlug[slug];
      if (!g) throw new Error(`${self.slug}: more-link to unknown guide "${slug}"`);
      return g.live
        ? `<p class="g-more"><a href="${g.url}">Read the full guide: ${esc(g.short)} →</a></p>`
        : `<p class="g-more"><span class="g-soon">Full guide coming ${fmtDate(g.publish)}: ${esc(g.short)}.</span></p>`;
    })
    .replace(/\{\{cta\}\}/g, ctaBox(self));
}
function ctaBox(g) {
  return `<aside class="g-cta" aria-label="Free automation scoper">
  <h2>Find your own biggest gaps in two minutes</h2>
  <p>The free automation scoper asks six quick questions about how your business runs, then shows your three biggest automation gaps, the hours and money behind each, and a first step for each one. No sign-up needed.</p>
  <div class="btn-row">
    <a href="/ai-gap-check" class="btn-primary" data-cta-path="gapcheck" data-sdfm-cta data-sdfm-label="guide_${g.slug.replace(/-/g, '_')}_scoper">Try the automation scoper${arrow}</a>
    <a href="/sample-report" class="btn-secondary" data-sdfm-cta data-sdfm-label="guide_${g.slug.replace(/-/g, '_')}_sample">See a sample report</a>
  </div>
</aside>`;
}

// ---------- shared page chrome (matches the hand-written pages) ----------
function head({ title, description, canonical, ogType, extraMeta = '', jsonld }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <!-- Google Consent Mode v2: default consent -->
  <script>
    window.dataLayer = window.dataLayer || [];

    function gtag() {
      dataLayer.push(arguments);
    }

    gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      wait_for_update: 500
    });

    // Restore consent for returning visitors.
    try {
      if (localStorage.getItem('sdfm_cookie_consent') === 'accepted') {
        gtag('consent', 'update', {
          analytics_storage: 'granted',
          ad_storage: 'granted',
          ad_user_data: 'granted',
          ad_personalization: 'granted'
        });
      }
    } catch (e) {
      // If storage is unavailable, consent remains denied.
    }
  </script>
  <!-- End Google Consent Mode v2 -->
  <!-- Google Tag Manager -->
  <script>
  (function(w,d,s,l,i){
    w[l]=w[l]||[];
    w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});
    var f=d.getElementsByTagName(s)[0],
        j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';
    j.async=true;
    j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;
    f.parentNode.insertBefore(j,f);
  })(window,document,'script','dataLayer','GTM-58B8ZQVH');
  </script>
  <!-- End Google Tag Manager -->
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${canonical}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
  <meta name="theme-color" content="#141211">
  <meta name="author" content="${ogType === 'article' ? AUTHOR.name : 'SDFM Group Limited'}">
${extraMeta}
  <!-- Open Graph -->
  <meta property="og:site_name" content="SDFM Group Limited">
  <meta property="og:locale" content="en_US">
  <meta property="og:type" content="${ogType}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${SITE}/assets/og-background.webp">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="SDFM Group: AI and systems that transform businesses">

  <!-- Twitter / X -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${SITE}/assets/og-background.webp">
  <meta name="twitter:image:alt" content="SDFM Group: AI and systems that transform businesses">

  <script>document.documentElement.classList.add('js');</script>
  <link rel="preload" href="/assets/fonts/dm-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/styles.css?v=9">
  <link rel="stylesheet" href="/css/guides.css?v=2">
  <link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48.png">
  <link rel="icon" type="image/png" href="/assets/logo.png">
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">

  <!-- Structured data -->
  <script type="application/ld+json">
${JSON.stringify(jsonld, null, 2)}
  </script>

  <!-- Meta Pixel and LinkedIn Insight Tag: loaded from js/cookie-consent.js only after the visitor accepts -->

  <!-- SDFM first-party analytics -->
  <script async src="https://spm.sdfmgroup.com/sdfm-tracker.js"
          data-endpoint="https://kvlietqeafjtwojkqnqa.supabase.co"
          data-key="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt2bGlldHFlYWZqdHdvamtxbnFhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNzM0MDQsImV4cCI6MjEwMzk0OTQwNH0.S_TbT7Fnm83PCdrUoiNksgvtZaSDaDjoALnJzA8NoGk"></script>
  <!-- Metricool tracking -->
  <script>function loadScript(a){var b=document.getElementsByTagName("head")[0],c=document.createElement("script");c.type="text/javascript",c.src="https://tracker.metricool.com/resources/be.js",c.onreadystatechange=a,c.onload=a,b.appendChild(c)}loadScript(function(){beTracker.t({hash:"c5a9d9789c1da13328f4bc46ce04607e"})});</script>
</head>
<body>
  <!-- Google Tag Manager (noscript) -->
  <noscript>
    <iframe src="https://www.googletagmanager.com/ns.html?id=GTM-58B8ZQVH"
            height="0" width="0"
            style="display:none;visibility:hidden">
    </iframe>
  </noscript>
  <!-- End Google Tag Manager (noscript) -->
  <a href="#main" class="skip-link">Skip to content</a>

  <!-- ===== NAVIGATION ===== -->
  <header class="site-header theme-dark">
    <div class="header-inner">
      <a href="/" class="brand"><img src="/assets/logo-white.png" alt="SDFM Group Limited" width="110" height="44"></a>
      <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu"><span></span><span></span><span></span></button>
      <nav aria-label="Primary">
        <ul class="nav-links" id="site-nav">
          <li><a href="/ai-gap-check">Automation scoper</a></li>
          <li><a href="/industry-solutions">Industry solutions</a></li>
          <li><a href="/custom-builds">Custom builds</a></li>
          <li><a href="/guides/" aria-current="page">Guides</a></li>
          <li><a href="/contact" class="nav-cta" data-cta-path="contact" data-sdfm-cta data-sdfm-label="nav_contact">Contact us</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <!-- ===== /NAVIGATION ===== -->
`;
}

const FOOTER = read(path.join(ROOT, 'sample-report.html')).match(/  <!-- ===== FOOTER ===== -->[\s\S]*<\/html>\n?/)[0];

const ORG = { '@id': `${SITE}/#organization` };
const PERSON = {
  '@type': 'Person',
  '@id': `${SITE}/guides/#flex-kipkoech`,
  name: AUTHOR.name,
  jobTitle: 'Founder',
  worksFor: ORG,
  description: AUTHOR.bio,
};

function cardHtml(g, { feature = false, label } = {}) {
  const mins = readMins(g);
  return `<a class="g-card${feature ? ' g-card-feature' : ''}" href="${g.url}">
  <span class="g-card-k">${esc(label || (g.kind === 'pillar' ? 'Start here · Complete guide' : `Guide · ${mins} min read`))}</span>
  <h3>${esc(g.short)}</h3>
  <p>${esc(g.summary)}</p>
  <span class="g-card-foot">Read the guide →</span>
</a>`;
}
function soonCardHtml(g) {
  return `<div class="g-card g-card-soon">
  <span class="g-card-k">Coming ${fmtDate(g.publish)}</span>
  <h3>${esc(g.short)}</h3>
  <p>${esc(g.summary)}</p>
</div>`;
}
function readMins(g) {
  const words = stripTags(g.lead + ' ' + g.body + ' ' + (g.faq || []).map((f) => f.q + ' ' + f.a).join(' ')).split(' ').length;
  return Math.max(3, Math.round(words / 220));
}

// ---------- article / pillar page ----------
function renderGuide(g) {
  const canonical = SITE + g.url;
  const crumbs = [{ name: 'Guides', url: '/guides/' }];
  if (g.kind !== 'pillar') crumbs.push({ name: pillar.short, url: pillar.url });
  crumbs.push({ name: g.short, url: g.url });

  const graph = [
    {
      '@type': g.kind === 'pillar' ? 'Article' : 'BlogPosting',
      '@id': `${canonical}#article`,
      headline: g.h1,
      description: g.description,
      url: canonical,
      mainEntityOfPage: canonical,
      image: `${SITE}/assets/og-background.webp`,
      datePublished: g.publish,
      dateModified: g.updated,
      inLanguage: 'en',
      author: { '@id': PERSON['@id'] },
      publisher: ORG,
      isPartOf: { '@id': `${SITE}/#website` },
      ...(g.keyword ? { keywords: g.keyword } : {}),
      ...(g.kind !== 'pillar' ? { isPartOf: { '@id': `${SITE}${pillar.url}#article` } } : {}),
    },
    PERSON,
    {
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: SITE + c.url })),
    },
  ];
  if (g.faq && g.faq.length) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${canonical}#faq`,
      mainEntity: g.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: stripTags(f.a) } })),
    });
  }

  const extraMeta = `  <meta property="article:published_time" content="${g.publish}">
  <meta property="article:modified_time" content="${g.updated}">
  <meta property="article:author" content="${AUTHOR.name}">
`;

  const crumbHtml = crumbs.map((c, i) => (i < crumbs.length - 1 ? `<a href="${c.url}">${esc(c.name)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(c.name)}</span>`)).join('');
  const updatedNote = g.updated !== g.publish ? `<span class="g-dot" aria-hidden="true"></span><span>Updated <time datetime="${g.updated}">${fmtDate(g.updated)}</time></span>` : '';

  const takeaways = g.takeaways && g.takeaways.length
    ? `<aside class="g-takeaways" aria-labelledby="tk-h"><h2 id="tk-h">Key takeaways</h2><ul>${g.takeaways.map((t) => `<li>${t}</li>`).join('')}</ul></aside>`
    : '';
  const faq = g.faq && g.faq.length
    ? `<section class="g-faq" aria-labelledby="faq-h"><h2 id="faq-h">Frequently asked questions</h2>
${g.faq.map((f) => `<details><summary>${esc(f.q)}</summary><div>${expand(f.a.startsWith('<') ? f.a : `<p>${f.a}</p>`, g)}</div></details>`).join('\n')}
</section>`
    : '';
  const sources = g.sources && g.sources.length
    ? `<section class="g-sources" aria-labelledby="src-h"><h2 id="src-h">Sources</h2><ol>${g.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ol></section>`
    : '';
  const author = `<aside class="g-author" aria-label="About the author"><span class="g-avatar" aria-hidden="true">${AUTHOR.initials}</span><div><p class="g-author-name">${AUTHOR.name}, ${AUTHOR.role}</p><p>${AUTHOR.bio}</p></div></aside>`;

  // Related: the pillar lists every article; an article lists the pillar plus up to 3 live siblings.
  let related = '';
  if (g.kind === 'pillar') {
    const cards = guides.filter((x) => x.kind !== 'pillar').map((x) => (x.live ? cardHtml(x) : soonCardHtml(x))).join('\n');
    related = `<section class="g-related" aria-labelledby="rel-h"><div class="g-related-head"><h2 id="rel-h">Every guide in this series</h2></div><div class="g-cards">
${cards}
</div></section>`;
  } else {
    const sibs = (g.relatedGuides || []).map((s) => bySlug[s]).filter((x) => x && x.live && x.slug !== g.slug);
    for (const x of liveArticles) if (sibs.length < 3 && x.slug !== g.slug && !sibs.includes(x)) sibs.push(x);
    const cards = [cardHtml(pillar), ...sibs.slice(0, 3).map((x) => cardHtml(x))].join('\n');
    related = `<section class="g-related" aria-labelledby="rel-h"><div class="g-related-head"><h2 id="rel-h">Keep reading</h2><a class="link-arrow" href="/guides/">All guides${arrow}</a></div><div class="g-cards">
${cards}
</div></section>`;
  }

  return head({ title: g.title, description: g.description, canonical, ogType: 'article', extraMeta, jsonld: { '@context': 'https://schema.org', '@graph': graph } }) + `
  <main id="main">

    <section class="page-hero theme-dark">
      <div class="container">
        <nav class="crumbs" aria-label="Breadcrumb">${crumbHtml}</nav>
        <div class="hero-split no-image">
          <div class="hero-in">
            ${g.kind === 'pillar' ? '<span class="g-kicker">Complete guide</span>' : ''}
            <h1 class="h1">${esc(g.h1)}</h1>
            <p class="lead">${g.lead}</p>
            <p class="g-byline"><span>By <strong>${AUTHOR.name}</strong>, ${AUTHOR.role}</span><span class="g-dot" aria-hidden="true"></span><time datetime="${g.publish}">${fmtDate(g.publish)}</time>${updatedNote}<span class="g-dot" aria-hidden="true"></span><span>${readMins(g)} min read</span></p>
          </div>
        </div>
      </div>
    </section>

    <section class="path-body">
      <div class="container">
        <div class="g-wrap">
          <article class="g-prose">
${takeaways}
${expand(g.body, g)}
${faq}
${ctaBox(g)}
${sources}
${author}
          </article>
        </div>
${related}
      </div>
    </section>

  </main>

` + FOOTER;
}

// ---------- hub ----------
function renderHub() {
  const canonical = `${SITE}/guides/`;
  const title = 'Automation Guides for Service Businesses | SDFM Group';
  const description = 'Practical guides to finding where automation pays off in a service business: what to automate first, how to work out the return and how to fix the gaps.';
  const graph = [
    {
      '@type': 'CollectionPage',
      '@id': `${canonical}#webpage`,
      url: canonical,
      name: title,
      description,
      isPartOf: { '@id': `${SITE}/#website` },
      inLanguage: 'en',
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: live.map((g, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + g.url, name: g.h1 })),
      },
    },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Guides', item: canonical }] },
  ];
  const cards = [cardHtml(pillar, { feature: true }), ...guides.filter((g) => g.kind !== 'pillar').map((g) => (g.live ? cardHtml(g) : soonCardHtml(g)))].join('\n');
  return head({ title, description, canonical, ogType: 'website', jsonld: { '@context': 'https://schema.org', '@graph': graph } }) + `
  <main id="main">

    <section class="page-hero theme-dark">
      <div class="container">
        <nav class="crumbs" aria-label="Breadcrumb"><span aria-current="page">Guides</span></nav>
        <div class="hero-split no-image">
          <div class="hero-in">
            <h1 class="h1">Automation guides for service businesses</h1>
            <p class="lead">Practical, plain-English guides on where automation pays off in consultancies, agencies, law and accounting firms and other service businesses: what to automate first, how to work out the return, and how to close the most common gaps.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="path-body">
      <div class="container">
        <div class="g-cards">
${cards}
        </div>
      </div>
    </section>

  </main>

` + FOOTER.replace('<li><a href="/guides/">Guides</a></li>', '<li><a href="/guides/" aria-current="page">Guides</a></li>');
}

// ---------- service page blocks ----------
function serviceBlock(key) {
  const list = liveArticles.filter((g) => (g.related || []).includes(key));
  if (key === 'index' || list.length) list.unshift(pillar);
  if (!list.length || !pillar.live) return '';
  const heading = key === 'index' ? 'Guides: where automation pays off' : 'Guides on this topic';
  return `    <section class="section-paper section-tight" aria-labelledby="guides-h">
      <div class="container">
        <div class="g-related-head"><h2 id="guides-h">${heading}</h2><a class="link-arrow" href="/guides/">All guides${arrow}</a></div>
        <div class="g-cards">
${list.slice(0, 4).map((g) => cardHtml(g)).join('\n')}
        </div>
      </div>
    </section>`;
}

// ---------- run ----------
fs.mkdirSync(OUT, { recursive: true });
for (const g of live) write(`guides/${g.slug}.html`, renderGuide(g));
// Remove any served guide whose source was deleted or moved to a later date.
for (const f of fs.readdirSync(OUT)) {
  if (f === 'index.html' || !f.endsWith('.html')) continue;
  const slug = f.replace(/\.html$/, '');
  if (!bySlug[slug] || !bySlug[slug].live) { fs.unlinkSync(path.join(OUT, f)); changed.add(`guides/${f}`); }
}
write('guides/index.html', renderHub());

for (const [key, page] of Object.entries(SERVICE_PAGES)) {
  let html = read(path.join(ROOT, page.file));
  html = replaceRegion(html, 'guides', serviceBlock(key), page.file);
  // Inline "how to fix this" links next to matching gaps in the sample report.
  html = html.replace(/<!-- guide-inline:([a-z0-9-]+) -->[\s\S]*?<!-- \/guide-inline -->/g, (_, slug) => {
    const g = bySlug[slug];
    const inner = g && g.live ? `<p class="sr-guide"><a href="${g.url}">How to close this gap: ${esc(g.short)} →</a></p>` : '';
    return `<!-- guide-inline:${slug} -->${inner}<!-- /guide-inline -->`;
  });
  write(page.file, html);
}

// llms.txt
{
  const lines = ['## Guides', '', `- [All guides](${SITE}/guides/): practical guides on finding where automation pays off in a service business.`];
  for (const g of live) lines.push(`- [${g.short}](${SITE}${g.url}): ${stripTags(g.summary)}`);
  write('llms.txt', replaceRegion(read(path.join(ROOT, 'llms.txt')), 'guides', lines.join('\n'), 'llms.txt'));
}

// _redirects: .html addresses of guides go to the clean URL
{
  const lines = ['/guides/index.html        /guides/             301!'];
  for (const g of live) lines.push(`/guides/${g.slug}.html  /guides/${g.slug}  301!`);
  write('_redirects', replaceRegion(read(path.join(ROOT, '_redirects')), 'guides', lines.join('\n'), '_redirects'));
}

// sitemap.xml: guide entries, then lastmod = today for every page this run changed
{
  let xml = read(path.join(ROOT, 'sitemap.xml'));
  const prev = Object.fromEntries([...xml.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => [m[1], m[2]]));
  const entry = (loc, lastmod) => `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`;
  const hubLoc = `${SITE}/guides/`;
  const guideEntries = [entry(hubLoc, changed.has('guides/index.html') ? TODAY : prev[hubLoc] || TODAY)];
  for (const g of live) {
    const loc = SITE + g.url;
    guideEntries.push(entry(loc, changed.has(`guides/${g.slug}.html`) ? TODAY : prev[loc] || g.updated));
  }
  xml = replaceRegion(xml, 'guides', guideEntries.join('\n'), 'sitemap.xml');
  for (const page of Object.values(SERVICE_PAGES)) {
    if (!changed.has(page.file)) continue;
    const loc = SITE + page.url;
    xml = xml.replace(new RegExp(`(<loc>${loc.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}</loc>\\s*<lastmod>)[^<]+`), `$1${TODAY}`);
  }
  write('sitemap.xml', xml);
}

console.log(`Guides run for ${TODAY}: ${live.length}/${guides.length} live.`);
console.log(changed.size ? `Changed:\n  ${[...changed].join('\n  ')}` : 'No changes.');
const next = guides.filter((g) => !g.live).sort((a, b) => a.publish.localeCompare(b.publish))[0];
if (next) console.log(`Next release: ${next.slug} on ${next.publish}`);
