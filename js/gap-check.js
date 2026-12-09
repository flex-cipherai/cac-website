/* ============================================
   SDFM GROUP LIMITED — Automation Scoper (v2)
   The free assessment on /ai-gap-check:
     1. six tap-to-answer questions, the first one in the hero;
     2. the snapshot, shown at once: readiness, three gaps, hours and value, a first step each;
     3. optional: about five more questions on their top area, then the full report and PDF;
     4. "email me my results" (an email only), and the hot ask (name and phone or email).
   Everything goes through the gap-assessment Edge Function, which holds the AI key and the rules; this
   file only shows what comes back. Text from the server is written with textContent, never innerHTML,
   because it comes from visitors or an AI model.
   ============================================ */

(function () {
  'use strict';

  var root = document.getElementById('gc');
  if (!root) return;

  var ENDPOINT = window.SDFM_SCOPER_ENDPOINT || 'https://kvlietqeafjtwojkqnqa.supabase.co/functions/v1/gap-assessment';
  // Public anon key (same one forms.js and the analytics tracker use). It only lets the browser call the function.
  var ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt2bGlldHFlYWZqdHdvamtxbnFhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNzM0MDQsImV4cCI6MjEwMzk0OTQwNH0.S_TbT7Fnm83PCdrUoiNksgvtZaSDaDjoALnJzA8NoGk';
  var WHATSAPP = '254757230579';
  var TOKEN_KEY = 'sdfm_scoper_token';
  var QUIZ_KEY = 'sdfm_scoper_quiz';
  var INTERNAL_KEY = 'sdfm_internal';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var renderedAt = Date.now();

  /* ---------- the six questions (keys must match _shared/gapSnapshot.ts) ---------- */

  var PAIN = [
    ['sales', 'Enquiries and follow-up'], ['customer_service', 'Customer messages and support'],
    ['operations', 'Scheduling and getting the work done'], ['finance', 'Invoicing and getting paid'],
    ['data_reporting', 'Reports and knowing the numbers'], ['inventory', 'Stock and suppliers'],
    ['people_admin', 'Staff admin, leave and payroll'], ['marketing', 'Marketing and content']
  ];
  function painLabel(key) { for (var i = 0; i < PAIN.length; i++) if (PAIN[i][0] === key) return PAIN[i][1]; return 'this work'; }

  var QUESTIONS = [
    { key: 'pain', type: 'one', title: function () { return 'Where does your team lose the most time?'; }, hint: 'Pick the one that hurts most.', options: PAIN },
    { key: 'team', type: 'one', title: function () { return 'How many people work in the business?'; },
      options: [['1_5', '1 to 5 people'], ['6_15', '6 to 15'], ['16_50', '16 to 50'], ['51_200', '51 to 200'], ['200_plus', 'More than 200']] },
    { key: 'channels', type: 'many', title: function () { return 'Where do customer requests and enquiries come in?'; }, hint: 'Pick all that apply.',
      options: [['whatsapp', 'WhatsApp'], ['calls', 'Phone calls'], ['email', 'Email'], ['web_forms', 'Website forms'], ['social', 'Social media messages'], ['walk_ins', 'Walk-ins']] },
    { key: 'tools', type: 'many', title: function () { return 'What do you use to run the business today?'; }, hint: 'Pick all that apply.',
      options: [['paper', 'Paper or notebooks'], ['sheets', 'Excel or Google Sheets'], ['whatsapp_groups', 'WhatsApp groups'], ['accounting', 'Accounting software'], ['crm', 'A CRM'], ['industry', 'Software made for our industry'], ['none', 'Nothing much yet']] },
    { key: 'hours', type: 'one', title: function (a) { return 'Roughly how many hours a week does your team spend on ' + painLabel(a.pain).toLowerCase() + '?'; },
      hint: 'Add up everyone involved. A rough guess is fine.',
      options: [['lt5', 'Under 5 hours'], ['5_10', '5 to 10 hours'], ['10_20', '10 to 20 hours'], ['20_40', '20 to 40 hours'], ['40_plus', 'More than 40 hours']] },
    { key: 'tracking', type: 'one', title: function () { return 'Where do you see where each job, lead or invoice stands?'; },
      options: [['head', "In someone's head"], ['paper', 'A notebook or whiteboard'], ['sheet', 'A spreadsheet'], ['system', 'A system most of us use'], ['dashboards', 'A system with dashboards']] },
    { key: 'details', type: 'details', title: function () { return 'Last step. Anything to add?'; }, hint: 'All optional. Your results come next.' }
  ];
  var CURRENCIES = [['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'British pound'], ['KES', 'Kenyan shilling'], ['AED', 'UAE dirham'], ['CAD', 'Canadian dollar'], ['AUD', 'Australian dollar'], ['ZAR', 'South African rand'], ['INR', 'Indian rupee'], ['NGN', 'Nigerian naira']];

  /* ---------- state ---------- */

  var state = {
    step: 0, answers: { pain: '', team: '', channels: [], tools: [], hours: '', tracking: '', note: '' },
    details: { company_name: '', website: '', currency: guessCurrency() },
    token: null, snapshot: null, report: null, progress: null, busy: false,
    emailed: false, email: '', contacted: false, view: 'snapshot', firstTap: false, pdfBusy: false
  };

  var $ = function (sel) { return root.querySelector(sel); };
  var panels = { quiz: $('[data-panel="quiz"]'), results: $('[data-panel="results"]'), chat: $('[data-panel="chat"]'), working: $('[data-panel="working"]') };

  /* ---------- helpers ---------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function svgEl(tag, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  function num(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function money(n, cur) { return (cur || 'USD') + ' ' + num(n); }
  function hours(a, b) { return a === b ? a + ' h' : a + ' to ' + b + ' h'; }

  function guessCurrency() {
    var z = '';
    try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { z = ''; }
    if (z === 'Africa/Nairobi') return 'KES';
    if (z === 'Africa/Lagos') return 'NGN';
    if (z === 'Africa/Johannesburg') return 'ZAR';
    if (z === 'Asia/Dubai') return 'AED';
    if (z === 'Asia/Kolkata' || z === 'Asia/Calcutta') return 'INR';
    if (z === 'Europe/London' || z === 'Europe/Belfast') return 'GBP';
    if (z.indexOf('Europe/') === 0) return 'EUR';
    if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Montreal)$/.test(z)) return 'CAD';
    if (z.indexOf('Australia/') === 0) return 'AUD';
    return 'USD';
  }
  function timezone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }

  function track(type, props) {
    try {
      if (window.sdfm && window.sdfm.__loaded && window.sdfm.track) window.sdfm.track(type, props || {});
      else { window.sdfmq = window.sdfmq || []; window.sdfmq.push(['track', type, props || {}]); }
    } catch (e) { /* analytics must never break the tool */ }
    try { (window.dataLayer = window.dataLayer || []).push({ event: type, tool: 'ai_gap_check' }); } catch (e) { /* same */ }
  }

  function store(key, value) {
    try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); } catch (e) { /* private mode */ }
  }
  function read(key) { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } }
  function isInternal() { return read(INTERNAL_KEY) === '1'; }

  function attribution() {
    var out = {};
    try { out = JSON.parse(sessionStorage.getItem('sdfm_attribution') || 'null') || {}; } catch (e) { out = {}; }
    return {
      referrer: (out.referrer || document.referrer || '').slice(0, 300),
      utm_source: out.utm_source || '', utm_medium: out.utm_medium || '', utm_campaign: out.utm_campaign || '', utm_term: out.utm_term || ''
    };
  }

  function api(action, payload, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 60000) : null;
    var body = { action: action };
    Object.keys(payload || {}).forEach(function (k) { body[k] = payload[k]; });
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON_KEY, Authorization: 'Bearer ' + ANON_KEY },
      body: JSON.stringify(body), keepalive: action === 'event', signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, data: data || {} }; });
    }).catch(function () { return { status: 0, data: {} }; })
      .then(function (r) { if (timer) clearTimeout(timer); return r; });
  }

  function whatsappLink(text) { return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(text); }
  function setAlert(node, html) { node.innerHTML = html || ''; node.hidden = !html; } // only our own fixed strings
  var HELP = ' <a href="' + whatsappLink("Hi SDFM, I tried the automation scoper on your website and it didn't work.") + '" target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a>.';

  function setStage(name, opts) {
    opts = opts || {};
    root.setAttribute('data-stage', name);
    Object.keys(panels).forEach(function (k) { panels[k].hidden = k !== name; });
    if (opts.scroll !== false) keepInView();
  }
  // Bring the top of the card into view only if it has scrolled off the top of the screen.
  function keepInView() {
    var top = root.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) {
      window.scrollTo({ top: Math.max(0, top + window.pageYOffset - 84), behavior: REDUCED ? 'auto' : 'smooth' });
    }
  }

  /* ---------- 1. quick questions ---------- */

  var qBox = $('#gc-q');
  var backBtn = $('#gc-back');
  var countEl = $('#gc-count');
  var fill = $('#gc-progress-fill');
  var quizError = $('#gc-quiz-error');

  function saveQuiz() { store(QUIZ_KEY, { step: state.step, answers: state.answers, details: state.details }); }

  function renderQuestion(focus) {
    var q = QUESTIONS[state.step];
    var total = QUESTIONS.length - 1;
    qBox.textContent = '';
    setAlert(quizError, '');
    backBtn.hidden = state.step === 0;
    countEl.textContent = q.type === 'details' ? 'Almost done' : 'Question ' + (state.step + 1) + ' of ' + total;
    fill.style.width = Math.round((state.step / total) * 100) + '%';

    var h = el('h2', 'gc-q-title', q.title(state.answers));
    h.id = 'gc-q-title'; h.tabIndex = -1;
    qBox.appendChild(h);
    if (q.hint) qBox.appendChild(el('p', 'gc-q-hint', q.hint));

    if (q.type === 'details') { renderDetails(); }
    else {
      var group = el('div', 'gc-options' + (q.options.length > 6 ? ' is-long' : ''));
      group.setAttribute('role', 'group');
      group.setAttribute('aria-labelledby', 'gc-q-title');
      q.options.forEach(function (o) {
        var b = el('button', 'gc-option');
        b.type = 'button';
        b.appendChild(el('span', 'gc-option-mark'));
        b.appendChild(el('span', '', o[1]));
        var on = q.type === 'one' ? state.answers[q.key] === o[0] : state.answers[q.key].indexOf(o[0]) >= 0;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.addEventListener('click', function () { choose(q, o[0], b, group); });
        group.appendChild(b);
      });
      qBox.appendChild(group);
      if (q.type === 'many') {
        var next = el('button', 'btn-primary gc-next-btn', 'Next');
        next.type = 'button';
        next.id = 'gc-next-btn';
        next.disabled = !state.answers[q.key].length;
        next.addEventListener('click', function () { advance(); });
        qBox.appendChild(next);
      }
    }
    if (focus) h.focus({ preventScroll: true });
  }

  function choose(q, value, btn, group) {
    if (!state.firstTap) { state.firstTap = true; track('scoper_first_tap', { pain: q.key === 'pain' ? value : null }); }
    if (q.type === 'one') {
      state.answers[q.key] = value;
      Array.prototype.forEach.call(group.children, function (c) { c.setAttribute('aria-pressed', c === btn ? 'true' : 'false'); });
      saveQuiz();
      setTimeout(advance, REDUCED ? 0 : 160);
      return;
    }
    var list = state.answers[q.key];
    var i = list.indexOf(value);
    if (i >= 0) list.splice(i, 1); else list.push(value);
    // "Nothing much yet" and the real tools exclude each other.
    if (q.key === 'tools') {
      if (value === 'none' && i < 0) state.answers.tools = ['none'];
      else if (value !== 'none') state.answers.tools = state.answers.tools.filter(function (t) { return t !== 'none'; });
    }
    Array.prototype.forEach.call(group.children, function (c, idx) {
      c.setAttribute('aria-pressed', state.answers[q.key].indexOf(q.options[idx][0]) >= 0 ? 'true' : 'false');
    });
    $('#gc-next-btn').disabled = !state.answers[q.key].length;
    saveQuiz();
  }

  function advance() {
    if (state.step >= QUESTIONS.length - 1) return;
    state.step++;
    track('scoper_step', { step: state.step });
    saveQuiz();
    renderQuestion(true);
    keepInView();
  }

  backBtn.addEventListener('click', function () {
    if (state.step === 0) return;
    state.step--;
    saveQuiz();
    renderQuestion(true);
  });

  function field(name, label, type, opts) {
    opts = opts || {};
    var wrap = el('div', 'gc-field' + (opts.full ? ' full' : ''));
    var id = (opts.prefix || 'gcq-') + name;
    var lab = el('label', '', label);
    lab.htmlFor = id;
    if (opts.optional) { lab.appendChild(document.createTextNode(' ')); lab.appendChild(el('span', 'gc-opt', '(optional)')); }
    var input;
    if (type === 'select') {
      input = el('select');
      (opts.options || []).forEach(function (o) { var op = el('option', '', o[1]); op.value = o[0]; input.appendChild(op); });
    } else if (type === 'textarea') { input = el('textarea'); input.rows = 3; }
    else { input = el('input'); input.type = type; }
    input.id = id; input.name = name;
    if (opts.autocomplete) input.autocomplete = opts.autocomplete;
    if (opts.inputmode) input.inputMode = opts.inputmode;
    if (opts.max) input.maxLength = opts.max;
    if (opts.placeholder) input.placeholder = opts.placeholder;
    if (opts.value != null) input.value = opts.value;
    var err = el('p', 'gc-error'); err.id = id + '-err'; err.hidden = true; err.setAttribute('data-error-for', name);
    input.setAttribute('aria-describedby', err.id);
    wrap.appendChild(lab); wrap.appendChild(input); wrap.appendChild(err);
    return wrap;
  }

  function fieldError(form, name, text) {
    var msg = form.querySelector('[data-error-for="' + name + '"]');
    if (msg) { msg.textContent = text || ''; msg.hidden = !text; }
    var input = form.elements[name];
    if (!input || !input.closest) return;
    var w = input.closest('.gc-field');
    if (w) w.classList.toggle('has-error', !!text);
    if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }

  function renderDetails() {
    var f = el('form', 'gc-form gc-details-form');
    f.noValidate = true;
    var hp = el('div', 'hp'); hp.setAttribute('aria-hidden', 'true');
    var hpl = el('label', '', 'Leave this empty'); var hpi = el('input'); hpi.type = 'text'; hpi.name = 'hp'; hpi.tabIndex = -1; hpi.autocomplete = 'off';
    hpl.appendChild(hpi); hp.appendChild(hpl); f.appendChild(hp);
    var grid = el('div', 'gc-grid');
    grid.appendChild(field('company_name', 'Business name', 'text', { optional: true, autocomplete: 'organization', max: 160, value: state.details.company_name }));
    grid.appendChild(field('website', 'Website', 'text', { optional: true, autocomplete: 'url', inputmode: 'url', max: 200, placeholder: 'www.yourcompany.com', value: state.details.website }));
    grid.appendChild(field('note', 'Anything about the problem we should know?', 'textarea', { optional: true, full: true, max: 500, value: state.answers.note, placeholder: 'For example: quotes take two days because the owner checks every price.' }));
    grid.appendChild(field('currency', 'Show money in', 'select', { options: CURRENCIES.map(function (c) { return [c[0], c[1] + ' (' + c[0] + ')']; }), value: state.details.currency }));
    f.appendChild(grid);
    var btn = el('button', 'btn-primary btn-large gc-submit');
    btn.type = 'submit';
    btn.setAttribute('data-sdfm-cta', ''); btn.setAttribute('data-sdfm-label', 'scoper_see_results');
    btn.appendChild(document.createTextNode('See my results'));
    f.appendChild(btn);
    f.appendChild(el('p', 'gc-note', 'Free, and nobody contacts you unless you ask. Please do not share passwords or your customers’ personal details.'));
    f.addEventListener('input', function (e) {
      var t = e.target;
      if (t.name === 'note') state.answers.note = t.value;
      else if (t.name in state.details) state.details[t.name] = t.value;
      fieldError(f, t.name, '');
      saveQuiz();
    });
    f.addEventListener('change', function (e) { if (e.target.name === 'currency') { state.details.currency = e.target.value; saveQuiz(); } });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var site = state.details.website.trim();
      if (site && !(/\./.test(site) && !/\s/.test(site))) {
        fieldError(f, 'website', 'Check the address, like www.company.com, or leave it empty.');
        track('scoper_validation_error', { field: 'website' });
        f.elements.website.focus();
        return;
      }
      buildSnapshot(f.elements.hp.value);
    });
    qBox.appendChild(f);
  }

  /* ---------- 2. the snapshot ---------- */

  var workingTitle = $('#gc-working-title');
  var workingLine = $('#gc-working-line');
  var workingError = $('#gc-working-error');
  var retryBtn = $('#gc-retry');
  var retryAction = null;
  var workTimer = null;

  function working(title, lines, onRetry) {
    setStage('working');
    workingTitle.textContent = title;
    setAlert(workingError, '');
    retryBtn.hidden = true;
    retryAction = onRetry;
    var i = 0;
    workingLine.textContent = lines[0];
    clearInterval(workTimer);
    workTimer = setInterval(function () { i = Math.min(i + 1, lines.length - 1); workingLine.textContent = lines[i]; }, 4000);
  }
  function workingFailed(title, html) {
    clearInterval(workTimer);
    workingTitle.textContent = title;
    workingLine.textContent = '';
    setAlert(workingError, html);
    retryBtn.hidden = !retryAction;
  }
  retryBtn.addEventListener('click', function () { if (retryAction) retryAction(); });

  function buildSnapshot(hp) {
    if (state.busy) return;
    state.busy = true;
    working('Working out your snapshot', ['Matching your answers to the gaps we see most often…', 'Working out the hours and money behind them…'], function () { buildSnapshot(hp); });
    var attr = attribution();
    api('snapshot', {
      answers: state.answers, company_name: state.details.company_name.trim(), website: state.details.website.trim(),
      currency: state.details.currency, timezone: timezone(), internal: isInternal(),
      page_url: window.location.href.split(/[?#]/)[0].slice(0, 300), referrer: attr.referrer, utm_source: attr.utm_source,
      utm_medium: attr.utm_medium, utm_campaign: attr.utm_campaign, utm_term: attr.utm_term,
      hp: hp || '', elapsed_ms: Date.now() - renderedAt
    }, 30000).then(function (r) {
      state.busy = false;
      clearInterval(workTimer);
      var d = r.data;
      if (r.status === 200 && d.ok && d.snapshot) {
        state.token = d.token;
        state.snapshot = d.snapshot;
        store(TOKEN_KEY, d.token);
        store(QUIZ_KEY, null);
        track('scoper_snapshot', { pain: state.answers.pain, readiness: d.snapshot.readiness.score });
        showResults('snapshot');
        return;
      }
      if (r.status === 400) {
        setStage('quiz');
        if (d.field === 'website') { state.step = QUESTIONS.length - 1; renderQuestion(true); }
        else { setAlert(quizError, 'One answer is missing. Please go back and check each question.'); }
        track('scoper_validation_error', { field: String(d.field || '') });
        return;
      }
      track('gap_check_error', { stage: 'snapshot', status: String(r.status), code: String(d.error || '') });
      workingFailed('That did not go through', {
        rate_limited: 'Too many tries from your network. Please wait a while, or' + HELP,
        disabled: 'The scoper is paused right now. <a href="/contact">Contact us</a> and we will run it with you.'
      }[d.error] || 'Nothing was lost: your answers are still here. Try again, or' + HELP);
    });
  }

  var tabs = $('#gc-tabs');
  var snapBox = $('#gc-snapshot');
  var reportBox = $('#gc-report');
  var nextBox = $('#gc-next');

  function scoreRing(score) {
    var wrap = el('div', 'gcr-score');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', 'Readiness score ' + score + ' out of 100');
    var svg = svgEl('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' });
    var C = 2 * Math.PI * 44;
    svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 44, class: 'gcr-ring-bg' }));
    svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 44, class: 'gcr-ring', transform: 'rotate(-90 50 50)', 'stroke-dasharray': (C * Math.max(0, Math.min(100, score)) / 100).toFixed(1) + ' ' + C.toFixed(1) }));
    wrap.appendChild(svg);
    var n = el('div', 'gcr-score-num');
    n.appendChild(el('strong', '', String(score)));
    n.appendChild(el('span', '', '/ 100'));
    wrap.appendChild(n);
    return wrap;
  }

  function renderSnapshot(s) {
    snapBox.textContent = '';
    var t = s.totals;
    var head = el('header', 'gcr-head');
    head.appendChild(scoreRing(s.readiness.score));
    var info = el('div', 'gcr-head-info');
    info.appendChild(el('p', 'gcr-eyebrow', 'Your snapshot' + (s.company ? ' · ' + s.company : '')));
    var title = el('h2', 'gcr-title gcr-title-sm', s.headline);
    title.id = 'gc-results-title'; title.tabIndex = -1;
    info.appendChild(title);
    info.appendChild(el('p', 'gcr-label', s.readiness.label + ' readiness for AI and automation'));
    info.appendChild(el('p', 'gcr-summary', s.readiness.summary));
    head.appendChild(info);
    snapBox.appendChild(head);

    var roi = el('section', 'gcr-roi');
    roi.appendChild(el('h3', 'gcr-roi-h', 'Time you could get back'));
    roi.appendChild(el('p', 'gcr-roi-big', 'About ' + hours(t.hours_low, t.hours_high) + ' a week'));
    roi.appendChild(el('p', 'gcr-roi-sub', 'Worth ' + money(t.value_low, t.currency) + ' to ' + money(t.value_high, t.currency) + ' a year in staff time.'));
    roi.appendChild(el('p', 'gcr-roi-note', s.method));
    snapBox.appendChild(roi);

    var gaps = el('section', 'gcr-section');
    gaps.appendChild(el('h3', 'gcr-h', 'Three gaps that stand out'));
    s.gaps.forEach(function (g) {
      var card = el('article', 'gcr-gap');
      var top = el('div', 'gcr-gap-top');
      top.appendChild(el('span', 'gcr-tag', g.area_label));
      card.appendChild(top);
      card.appendChild(el('h4', '', g.title));
      card.appendChild(el('p', '', g.finding));
      var dl = el('dl', 'gcr-dl');
      dl.appendChild(el('dt', '', 'First step'));
      dl.appendChild(el('dd', '', g.first_step));
      card.appendChild(dl);
      var foot = el('div', 'gcr-gap-foot');
      foot.appendChild(el('strong', '', hours(g.hours_low, g.hours_high) + ' a week'));
      foot.appendChild(el('span', '', money(g.value_low, t.currency) + ' to ' + money(g.value_high, t.currency) + ' a year'));
      foot.appendChild(el('span', 'gcr-basis', g.basis === 'stated' ? 'From the hours you gave us.' : 'Typical for a team your size.'));
      card.appendChild(foot);
      gaps.appendChild(card);
    });
    snapBox.appendChild(gaps);
  }

  /* ---------- the full report (same layout as before, for the area they went deeper on) ---------- */

  function roiStat(label, value, sub) {
    var d = el('div', 'gcr-stat');
    d.appendChild(el('span', 'gcr-stat-label', label));
    d.appendChild(el('strong', 'gcr-stat-value', value));
    if (sub) d.appendChild(el('span', 'gcr-stat-sub', sub));
    return d;
  }
  function section(title) { var s = el('section', 'gcr-section'); s.appendChild(el('h3', 'gcr-h', title)); return s; }

  function renderReport(report) {
    reportBox.textContent = '';
    var r = report.roi;
    var cur = r.currency || 'KES';
    var head = el('header', 'gcr-head');
    head.appendChild(scoreRing(report.readiness.score));
    var info = el('div', 'gcr-head-info');
    info.appendChild(el('p', 'gcr-eyebrow', 'Full report' + (report.scope ? ' · ' + report.scope.label : '')));
    var title = el('h2', 'gcr-title', report.company.name || 'Your business');
    title.id = 'gc-report-title'; title.tabIndex = -1;
    info.appendChild(title);
    info.appendChild(el('p', 'gcr-label', report.readiness.label + ' readiness for AI'));
    if (report.readiness.summary) info.appendChild(el('p', 'gcr-summary', report.readiness.summary));
    head.appendChild(info);
    var actions = el('div', 'gcr-actions');
    var pdf = el('button', 'btn-primary', 'Download PDF');
    pdf.type = 'button'; pdf.id = 'gc-pdf';
    pdf.setAttribute('data-sdfm-cta', ''); pdf.setAttribute('data-sdfm-label', 'gapcheck_report_pdf');
    pdf.addEventListener('click', downloadPdf);
    actions.appendChild(pdf);
    if (!state.emailed) {
      var mail = el('button', 'btn-secondary', 'Email it to me');
      mail.type = 'button';
      mail.addEventListener('click', function () { var f = document.getElementById('gcm-email'); if (f) { f.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' }); f.focus({ preventScroll: true }); } });
      actions.appendChild(mail);
    }
    head.appendChild(actions);
    reportBox.appendChild(head);
    if (report.company.summary) reportBox.appendChild(el('p', 'gcr-company', report.company.summary));
    if (report.executive_summary) {
      var exec = section('The short version');
      exec.classList.add('gcr-exec');
      exec.appendChild(el('p', '', report.executive_summary));
      reportBox.appendChild(exec);
    }

    var roi = el('section', 'gcr-roi');
    roi.appendChild(el('h3', 'gcr-roi-h', 'Projected return of closing these gaps'));
    if (r.quantified_gaps) {
      roi.appendChild(el('p', 'gcr-roi-big', money(r.annual_low, cur) + ' to ' + money(r.annual_high, cur)));
      roi.appendChild(el('p', 'gcr-roi-sub', 'a year in time and revenue recovered. Most likely ' + money(r.annual_expected, cur) + '.'));
      var stats = el('div', 'gcr-stats');
      stats.appendChild(roiStat('Time back', r.hours_per_week_recovered + ' h', 'every week'));
      stats.appendChild(roiStat('First-year ROI', r.roi_pct_low + '% to ' + r.roi_pct_high + '%', 'after what it takes to do the work'));
      stats.appendChild(roiStat('Payback', r.payback_months_best + ' to ' + r.payback_months_worst, 'months'));
      roi.appendChild(stats);
      roi.appendChild(el('p', 'gcr-roi-note', 'Counts ' + r.quantified_gaps + ' of the ' + report.gaps.length + ' gaps below, the ones where your answers gave enough figures.'));
    } else {
      roi.appendChild(el('p', 'gcr-roi-sub', 'Your answers did not include enough figures to put a reliable value on these gaps.'));
    }
    reportBox.appendChild(roi);

    var gaps = section('Gaps we found (' + report.gaps.length + ')');
    if (!report.gaps.length) gaps.appendChild(el('p', 'gcr-empty', 'No specific gaps came out of this conversation. That can mean this area is well run, or that the answers were brief.'));
    var lastArea = null;
    report.gaps.forEach(function (g) {
      if (g.area_label !== lastArea) { lastArea = g.area_label; gaps.appendChild(el('p', 'gcr-area-label', g.area_label)); }
      var card = el('article', 'gcr-gap');
      var top = el('div', 'gcr-gap-top');
      top.appendChild(el('span', 'gcr-tag', g.solution_label));
      card.appendChild(top);
      card.appendChild(el('h4', '', g.title));
      card.appendChild(el('p', '', g.finding));
      if (g.evidence) card.appendChild(el('p', 'gcr-evidence', 'You told us: ' + g.evidence));
      var dl = el('dl', 'gcr-dl');
      [['Why it happens', g.root_cause], ['Impact', g.impact], ['Opportunity', g.opportunity]].forEach(function (p) {
        if (p[1]) { dl.appendChild(el('dt', '', p[0])); dl.appendChild(el('dd', '', p[1])); }
      });
      if (g.first_steps && g.first_steps.length) {
        dl.appendChild(el('dt', '', 'Start yourself'));
        var dd = el('dd'); var ol = el('ol');
        g.first_steps.forEach(function (st) { ol.appendChild(el('li', '', st)); });
        dd.appendChild(ol); dl.appendChild(dd);
      }
      if (g.measure) { dl.appendChild(el('dt', '', 'Track')); dl.appendChild(el('dd', '', g.measure)); }
      if (dl.children.length) card.appendChild(dl);
      var foot = el('div', 'gcr-gap-foot');
      if (g.roi && g.roi.quantified) {
        foot.appendChild(el('strong', '', money(g.roi.annual_low, cur) + ' to ' + money(g.roi.annual_high, cur) + ' a year'));
        foot.appendChild(el('span', '', g.roi.hours_per_week_recovered + ' h/week back · ' + g.confidence + ' confidence'));
        if (g.basis) foot.appendChild(el('span', 'gcr-basis', 'How we got this: ' + g.basis));
      } else {
        foot.appendChild(el('span', '', 'Not enough figures to put a value on this one.'));
      }
      card.appendChild(foot);
      gaps.appendChild(card);
    });
    reportBox.appendChild(gaps);

    var areas = section(report.scope && report.scope.type === 'department' ? 'How each topic scored' : 'How each area scored');
    var grid = el('div', 'gcr-areas');
    report.areas.forEach(function (a) {
      var row = el('div', 'gcr-arearow');
      var hd = el('div', 'gcr-arearow-head');
      hd.appendChild(el('span', '', a.label));
      hd.appendChild(el('span', 'gcr-arearow-score', a.score == null ? 'Not discussed' : a.score + ' / 5'));
      row.appendChild(hd);
      if (a.score != null) {
        var bar = el('div', 'gcr-bar'); bar.setAttribute('aria-hidden', 'true');
        var f = el('span'); f.style.width = (a.score * 20) + '%'; bar.appendChild(f); row.appendChild(bar);
      }
      row.appendChild(el('p', '', a.finding));
      if (a.good_practice) row.appendChild(el('p', 'gcr-good', 'What good looks like: ' + a.good_practice));
      grid.appendChild(row);
    });
    areas.appendChild(grid);
    reportBox.appendChild(areas);

    if (report.strengths && report.strengths.length) {
      var str = section('Already working well');
      var ul = el('ul', 'gcr-list');
      report.strengths.forEach(function (s) { ul.appendChild(el('li', '', s)); });
      str.appendChild(ul);
      reportBox.appendChild(str);
    }
    if (report.risks && report.risks.length) {
      var risks = section('Risks worth knowing about');
      var rl = el('ul', 'gcr-list');
      report.risks.forEach(function (rk) { var li = el('li'); li.appendChild(el('strong', '', rk.title + '. ')); li.appendChild(document.createTextNode(rk.detail)); rl.appendChild(li); });
      risks.appendChild(rl);
      reportBox.appendChild(risks);
    }
    var notes = el('div', 'gcr-notes');
    (report.notes || []).forEach(function (n) { notes.appendChild(el('p', '', n)); });
    reportBox.appendChild(notes);
  }

  /* ---------- results view: tabs, and what to do next ---------- */

  function showTab(view) {
    state.view = view;
    var rep = view === 'report' && !!state.report;
    snapBox.hidden = rep;
    reportBox.hidden = !rep;
    $('#gc-tab-snapshot').setAttribute('aria-selected', rep ? 'false' : 'true');
    $('#gc-tab-report').setAttribute('aria-selected', rep ? 'true' : 'false');
  }
  $('#gc-tab-snapshot').addEventListener('click', function () { showTab('snapshot'); });
  $('#gc-tab-report').addEventListener('click', function () { showTab('report'); });

  function showResults(view, opts) {
    opts = opts || {};
    if (state.snapshot) renderSnapshot(state.snapshot);
    if (state.report) renderReport(state.report);
    tabs.hidden = !(state.snapshot && state.report);
    showTab(view === 'report' && state.report ? 'report' : 'snapshot');
    renderNext();
    setStage('results', { scroll: opts.scroll });
    if (opts.focus !== false) {
      var h = state.view === 'report' ? $('#gc-report-title') : $('#gc-results-title');
      if (h) setTimeout(function () { h.focus({ preventScroll: true }); }, 300);
    }
  }

  function renderNext() {
    nextBox.textContent = '';
    var row = el('div', 'gc-next-row');
    if (!state.report && state.snapshot) row.appendChild(deeperCard());
    row.appendChild(state.emailed ? emailedCard() : emailCard());
    nextBox.appendChild(row);
    nextBox.appendChild(state.contacted ? contactThanks() : contactCard());
    var again = el('button', 'gc-linkbtn gc-again', 'Start again with new answers');
    again.type = 'button';
    again.addEventListener('click', restart);
    nextBox.appendChild(again);
  }

  function deeperCard() {
    var pain = state.snapshot ? state.snapshot.pain.label.toLowerCase() : 'your top area';
    var box = el('section', 'gc-card gc-card-deeper');
    box.appendChild(el('h3', '', 'Get your full report'));
    box.appendChild(el('p', '', 'About five quick questions on ' + pain + ' turn this into a written report: root causes, first steps for each gap, what good looks like, the projected return and a PDF to keep.'));
    var b = el('button', 'btn-primary btn-large', 'Answer 5 more questions');
    b.type = 'button';
    b.setAttribute('data-sdfm-cta', ''); b.setAttribute('data-sdfm-label', 'scoper_go_deeper');
    b.addEventListener('click', startDeeper);
    box.appendChild(b);
    return box;
  }

  function emailedCard() {
    var box = el('section', 'gc-card gc-card-done');
    box.setAttribute('aria-live', 'polite');
    box.appendChild(el('h3', '', 'Sent to your inbox'));
    box.appendChild(el('p', '', 'We emailed your results to ' + (state.email || 'you') + ', with a link that opens them again any time. Three short follow-ups will come over the next two weeks; each has a link to stop them.'));
    return box;
  }

  function emailCard() {
    var box = el('section', 'gc-card gc-card-email');
    box.appendChild(el('h3', '', 'Email me my results'));
    box.appendChild(el('p', '', 'Get a link that opens these results, and your full report if you build one, whenever you need them.'));
    var f = el('form', 'gc-form');
    f.noValidate = true;
    f.appendChild(field('email', 'Your email', 'email', { prefix: 'gcm-', autocomplete: 'email', inputmode: 'email', max: 254, value: state.email }));
    f.appendChild(consentField('consent', 'Email me my results, then three short emails over two weeks with ideas for closing these gaps. I can stop them any time.'));
    var btn = el('button', 'btn-primary gc-submit', 'Email my results');
    btn.type = 'submit';
    btn.setAttribute('data-sdfm-cta', ''); btn.setAttribute('data-sdfm-label', 'scoper_email');
    f.appendChild(btn);
    var alertBox = el('div', 'gc-alert'); alertBox.setAttribute('role', 'alert'); alertBox.hidden = true;
    f.appendChild(alertBox);
    box.appendChild(f);
    var touched = false;
    f.addEventListener('input', function (e) { if (!touched) { touched = true; track('scoper_email_start'); } fieldError(f, e.target.name, ''); setAlert(alertBox, ''); });
    var busy = false;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var email = f.elements.email.value.trim().toLowerCase();
      var errs = {};
      if (!EMAIL_RE.test(email)) errs.email = 'Enter your email, like name@company.com';
      if (!f.elements.consent.checked) errs.consent = 'Tick the box so we can email you.';
      ['email', 'consent'].forEach(function (k) { fieldError(f, k, errs[k] || ''); });
      if (errs.email || errs.consent) { f.elements[errs.email ? 'email' : 'consent'].focus(); return; }
      busy = true; btn.disabled = true; btn.textContent = 'Sending…';
      api('email_report', { token: state.token, email: email, consent: true }, 30000).then(function (r) {
        busy = false; btn.disabled = false; btn.textContent = 'Email my results';
        var d = r.data;
        if (r.status === 200 && d.ok) {
          state.emailed = true; state.email = email;
          track('scoper_email', { stage: state.report ? 'report' : 'snapshot' });
          var done = emailedCard();
          box.parentNode.replaceChild(done, box);
          var cEmail = document.getElementById('gcc-email');
          if (cEmail && !cEmail.value) cEmail.value = email;
          return;
        }
        if (r.status === 400 && d.fields) { Object.keys(d.fields).forEach(function (k) { fieldError(f, k, d.fields[k]); }); return; }
        track('gap_check_error', { stage: 'email', status: String(r.status), code: String(d.error || '') });
        setAlert(alertBox, d.error === 'rate_limited' ? 'Too many tries from your network. Wait a little, or' + HELP : 'That did not send. Try again, or' + HELP);
      });
    });
    return box;
  }

  function consentField(name, text) {
    var wrap = el('div', 'gc-field full');
    var label = el('label', 'gc-consent');
    var c = el('input'); c.type = 'checkbox'; c.name = name; c.id = 'gc-' + name + '-' + Math.random().toString(36).slice(2, 7);
    label.htmlFor = c.id;
    var span = el('span', '', text + ' ');
    var pol = el('a', '', 'Privacy policy');
    pol.href = '/privacy-policy#ai-gap-check'; pol.target = '_blank'; pol.rel = 'noopener';
    span.appendChild(pol);
    label.appendChild(c); label.appendChild(span);
    var err = el('p', 'gc-error'); err.hidden = true; err.setAttribute('data-error-for', name);
    wrap.appendChild(label); wrap.appendChild(err);
    return wrap;
  }

  function contactThanks() {
    var box = el('section', 'gcr-next gcr-next-done');
    box.id = 'contact';
    box.setAttribute('aria-live', 'polite');
    box.appendChild(el('h3', '', 'Thanks. We will be in touch.'));
    box.appendChild(el('p', '', 'Someone from SDFM Group will contact you within one working day to talk through these gaps, the order we would tackle them in and what each would cost.'));
    var a = el('a', 'btn-secondary', 'Message us on WhatsApp now');
    a.href = whatsappLink('Hi SDFM, I just ran the automation scoper' + (state.snapshot && state.snapshot.company ? ' for ' + state.snapshot.company : '') + '.');
    a.target = '_blank'; a.rel = 'noopener noreferrer';
    var row = el('div', 'btn-row'); row.appendChild(a); box.appendChild(row);
    return box;
  }

  function contactCard() {
    var box = el('section', 'gcr-next gcr-contact');
    box.id = 'contact';
    box.appendChild(el('h3', '', 'Want these costed and put in order?'));
    box.appendChild(el('p', '', 'Your results are yours either way. If you would like help, leave a number and we will call or message you to talk through which gaps to fix first and what each would cost. No obligation.'));
    var f = el('form', 'gc-form gcr-contact-form');
    f.noValidate = true;
    var grid = el('div', 'gc-grid');
    grid.appendChild(field('full_name', 'Your name', 'text', { prefix: 'gcc-', autocomplete: 'name', max: 120 }));
    grid.appendChild(field('phone', 'Phone or WhatsApp', 'tel', { prefix: 'gcc-', autocomplete: 'tel', inputmode: 'tel', max: 40, placeholder: '+254 712 345 678' }));
    grid.appendChild(field('email', 'Email', 'email', { prefix: 'gcc-', autocomplete: 'email', inputmode: 'email', max: 254, optional: true, value: state.email }));
    grid.appendChild(field('note', 'What should we look at first?', 'textarea', { prefix: 'gcc-', max: 1000, optional: true, full: true }));
    grid.appendChild(consentField('consent', 'I agree that SDFM Group may contact me about these results.'));
    f.appendChild(grid);
    var btn = el('button', 'btn-primary btn-large gc-submit', 'Contact me');
    btn.type = 'submit';
    btn.setAttribute('data-sdfm-cta', ''); btn.setAttribute('data-sdfm-label', 'gapcheck_report_contact');
    f.appendChild(btn);
    f.appendChild(el('p', 'gc-note', 'A phone number or an email is enough.'));
    var alertBox = el('div', 'gc-alert'); alertBox.setAttribute('role', 'alert'); alertBox.hidden = true;
    f.appendChild(alertBox);
    box.appendChild(f);

    var touched = false;
    f.addEventListener('input', function (e) { if (!touched) { touched = true; track('gap_check_contact_start'); } fieldError(f, e.target.name, ''); setAlert(alertBox, ''); });
    var busy = false;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var v = {
        full_name: f.elements.full_name.value.trim(), phone: f.elements.phone.value.trim(),
        email: f.elements.email.value.trim().toLowerCase(), note: f.elements.note.value.trim(), consent: f.elements.consent.checked
      };
      var errs = {};
      if (v.full_name.length < 2) errs.full_name = 'Enter your name.';
      if (v.phone && !/^\+?[\d\s().-]{7,20}$/.test(v.phone)) errs.phone = 'Enter a phone number with the country code.';
      if (!v.phone && !v.email) errs.phone = 'Enter a phone or WhatsApp number, or an email.';
      if (v.email && !EMAIL_RE.test(v.email)) errs.email = 'Check the email address.';
      if (!v.consent) errs.consent = 'Tick the box so we can contact you.';
      var first = null;
      ['full_name', 'phone', 'email', 'consent'].forEach(function (k) { fieldError(f, k, errs[k] || ''); if (errs[k] && !first) first = k; });
      if (first) { f.elements[first].focus(); return; }
      busy = true; btn.disabled = true; btn.textContent = 'Sending…';
      var payload = { token: state.token };
      Object.keys(v).forEach(function (k) { payload[k] = v[k]; });
      api('contact', payload, 30000).then(function (r) {
        busy = false; btn.disabled = false; btn.textContent = 'Contact me';
        var d = r.data;
        if (r.status === 200 && d.ok) {
          state.contacted = true;
          track('gap_check_contact', { stage: state.report ? 'report' : 'snapshot' });
          var thanks = contactThanks();
          box.parentNode.replaceChild(thanks, box);
          var h = thanks.querySelector('h3'); h.tabIndex = -1; h.focus({ preventScroll: true });
          return;
        }
        if (r.status === 400 && d.fields) {
          var ff = null;
          Object.keys(d.fields).forEach(function (k) { fieldError(f, k, d.fields[k]); if (!ff && f.elements[k]) ff = k; });
          if (ff) f.elements[ff].focus();
          return;
        }
        track('gap_check_error', { stage: 'contact', status: String(r.status), code: String(d.error || '') });
        setAlert(alertBox, d.error === 'rate_limited' ? 'Too many tries from your network. Wait a little, or' + HELP : 'That did not go through. Try again, or' + HELP);
      });
    });
    return box;
  }

  /* ---------- 3. going deeper: a short conversation ---------- */

  var log = $('#gc-log');
  var suggest = $('#gc-suggest');
  var compose = $('#gc-compose');
  var input = $('#gc-input');
  var sendBtn = $('#gc-send');
  var chatError = $('#gc-chat-error');
  var finishBtn = $('#gc-finish');
  var chatFill = $('#gc-chat-fill');
  var chatCount = $('#gc-chat-count');
  var chatHint = $('#gc-chat-hint');
  var replies = 0;

  $('#gc-chat-back').addEventListener('click', function () { showResults('snapshot'); });

  function startDeeper() {
    if (state.busy) return;
    state.busy = true;
    track('scoper_deepen');
    working('Getting your questions ready', ['Looking at your answers…'], startDeeper);
    api('deepen', { token: state.token }, 45000).then(function (r) {
      state.busy = false;
      clearInterval(workTimer);
      var d = r.data;
      if (r.status === 200 && d.ok) {
        log.textContent = '';
        replies = 0;
        (d.messages || []).forEach(function (m) { addMessage(m.role, m.content); if (m.role === 'user') replies++; });
        applyProgress(d.progress, false);
        renderSuggestions(d.suggested_replies);
        setStage('chat');
        setTimeout(function () { input.focus({ preventScroll: true }); }, 300);
        return;
      }
      if (d.error === 'not_found') return sessionLost();
      track('gap_check_error', { stage: 'deepen', status: String(r.status), code: String(d.error || '') });
      workingFailed('That did not load', 'Your snapshot is safe. Try again, or' + HELP);
    });
  }

  function addMessage(role, text) {
    var wrap = el('div', 'gc-msg gc-msg-' + (role === 'user' ? 'user' : 'bot'));
    wrap.appendChild(el('span', 'gc-msg-who', role === 'user' ? 'You' : 'SDFM assistant'));
    wrap.appendChild(el('p', '', text));
    log.appendChild(wrap);
    log.scrollTop = log.scrollHeight;
    return wrap;
  }

  function renderSuggestions(list) {
    suggest.textContent = '';
    var items = (list || []).filter(Boolean).slice(0, 4);
    items.forEach(function (text) {
      var b = el('button', 'gc-chip', text);
      b.type = 'button';
      b.addEventListener('click', function () { send(text); });
      suggest.appendChild(b);
    });
    suggest.hidden = !items.length;
  }

  function applyProgress(p, ready) {
    if (!p) return;
    state.progress = p;
    var max = p.max_user_turns || 7;
    var aim = Math.min(max, Math.max(p.min_user_turns || 3, 5));
    chatFill.style.width = Math.min(100, Math.round((p.user_turns / aim) * 100)) + '%';
    chatCount.textContent = p.can_finish ? 'Enough for your full report' : 'Question ' + Math.min(p.user_turns + 1, aim) + ' of about ' + aim;
    var canBuild = p.can_finish || p.at_limit;
    finishBtn.disabled = !canBuild;
    finishBtn.classList.toggle('is-ready', !!ready || canBuild);
    chatHint.textContent = ready || p.at_limit ? 'That is everything. Build your report now.' : canBuild ? 'You can build your report now, or answer one more for a sharper one.' : 'Your full report unlocks after ' + (p.min_user_turns || 3) + ' answers.';
    if (p.at_limit) { input.disabled = true; sendBtn.disabled = true; suggest.hidden = true; input.placeholder = 'That is everything we need. Build your report below.'; }
  }

  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 168) + 'px'; }
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); }
  });
  compose.addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });

  var CHAT_ERRORS = {
    ai_busy: 'The assistant is busy. Your answer is still in the box: press send again in a few seconds.',
    ai_unavailable: 'The assistant could not answer just now. Your answer is still in the box: try again, or' + HELP,
    busy: 'One moment, the assistant is still working on your last answer.',
    rate_limited: 'You are sending answers very quickly. Wait a minute and try again.',
    default: 'That did not send. Your answer is still in the box: check your connection and try again.'
  };

  function send(raw) {
    var text = String(raw || '').trim();
    if (!text || state.busy || (state.progress && state.progress.at_limit)) return;
    state.busy = true;
    setAlert(chatError, '');
    suggest.hidden = true;
    var bubble = addMessage('user', text);
    input.value = ''; autosize();
    input.disabled = true; sendBtn.disabled = true; finishBtn.disabled = true;
    var typing = el('div', 'gc-msg gc-msg-bot gc-typing');
    typing.setAttribute('aria-label', 'The assistant is typing');
    typing.appendChild(el('span', 'gc-msg-who', 'SDFM assistant'));
    var dots = el('p', 'gc-dots'); dots.innerHTML = '<i></i><i></i><i></i>'; typing.appendChild(dots);
    log.appendChild(typing); log.scrollTop = log.scrollHeight;

    api('chat', { token: state.token, message: text }, 60000).then(function (r) {
      var d = r.data;
      state.busy = false;
      typing.remove();
      input.disabled = false; sendBtn.disabled = false;
      if (r.status === 200 && d.ok) {
        replies++;
        if (replies === 1) track('gap_check_first_answer');
        addMessage('assistant', d.reply);
        applyProgress(d.progress, d.ready);
        renderSuggestions(d.suggested_replies);
        if (!input.disabled) input.focus({ preventScroll: true });
        return;
      }
      bubble.remove();
      input.value = text; autosize();
      if (state.progress) applyProgress(state.progress, false);
      if (d.error === 'turn_limit') { input.value = ''; applyProgress(d.progress, true); return; }
      if (d.error === 'finished') { resume(); return; }
      if (d.error === 'not_found') return sessionLost();
      track('gap_check_error', { stage: 'chat', status: String(r.status), code: String(d.error || '') });
      setAlert(chatError, CHAT_ERRORS[d.error] || CHAT_ERRORS['default']);
    });
  }

  finishBtn.addEventListener('click', buildReport);

  function buildReport() {
    if (state.busy) return;
    state.busy = true;
    track('gap_check_report_requested');
    working('Building your full report', [
      'Reading back through your answers…', 'Working out the hours and money behind each gap…',
      'Checking the numbers are realistic for a business your size…', 'Writing it up…'
    ], buildReport);
    api('report', { token: state.token }, 150000).then(function (r) {
      state.busy = false;
      clearInterval(workTimer);
      var d = r.data;
      if (r.status === 200 && d.ok && d.report) {
        state.report = d.report;
        track('gap_check_report', { gaps: d.report.gaps.length, readiness: d.report.readiness.score });
        showResults('report');
        return;
      }
      track('gap_check_error', { stage: 'report', status: String(r.status), code: String(d.error || '') });
      if (d.error === 'not_ready') { setStage('chat'); setAlert(chatError, 'A couple more answers are needed before the report can be built.'); return; }
      if (d.error === 'not_found') return sessionLost();
      workingFailed('The report did not finish', (d.error === 'ai_busy' || d.error === 'busy'
        ? 'The assistant is busy right now. Your answers are saved: try again in a minute.'
        : 'Something went wrong while building the report. Your answers are saved: try again, or' + HELP));
    });
  }

  /* ---------- PDF ---------- */

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.async = true; s.onload = resolve; s.onerror = function () { reject(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function downloadPdf() {
    if (state.pdfBusy || !state.report) return;
    state.pdfBusy = true;
    var btn = document.getElementById('gc-pdf');
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Preparing PDF…';
    var ready = window.SDFMGapPdf && (window.jspdf || window.jsPDF)
      ? Promise.resolve()
      : loadScript('/js/vendor/jspdf.umd.min.js').then(function () { return loadScript('/js/gap-check-pdf.js?v=7'); });
    ready.then(function () {
      return window.SDFMGapPdf.download(state.report, { name: (state.snapshot && state.snapshot.company) || state.report.company.name });
    }).then(function () {
      track('gap_check_pdf');
      api('event', { token: state.token, event: 'pdf_downloaded' }, 8000);
      btn.textContent = 'Downloaded. Download again';
    }).catch(function () {
      track('gap_check_error', { stage: 'pdf' });
      btn.textContent = label;
      if (!reportBox.querySelector('.gcr-pdf-error')) btn.parentNode.appendChild(el('p', 'gcr-pdf-error', 'The PDF could not be made on this device. You can print this page (Ctrl+P) and choose Save as PDF.'));
    }).then(function () { state.pdfBusy = false; btn.disabled = false; });
  }

  /* ---------- resume, links from emails, restart ---------- */

  function sessionLost() {
    store(TOKEN_KEY, null);
    state.token = null;
    working('This session has ended', [''], null);
    workingFailed('This session has ended', 'We could not find these results any more. <button type="button" class="gc-linkbtn" data-restart>Start again</button>');
  }
  workingError.addEventListener('click', function (e) { if (e.target.closest('[data-restart]')) restart(); });

  function resume(opts) {
    opts = opts || {};
    var token = read(TOKEN_KEY);
    if (!token) return Promise.resolve(false);
    state.token = token;
    return api('resume', { token: token }, 20000).then(function (r) {
      var d = r.data;
      if (r.status !== 200 || !d.ok || d.flow !== 'v2') {
        if (r.status === 404 || (d.ok && d.flow !== 'v2')) store(TOKEN_KEY, null);
        state.token = null;
        return false;
      }
      state.snapshot = d.snapshot;
      state.report = d.report;
      state.emailed = !!d.emailed;
      state.email = d.email || '';
      state.contacted = !!d.contacted;
      if (d.answers) state.answers = d.answers;
      if (!d.report && d.messages && d.messages.length) {
        // Mid-way through the deeper questions: back to the conversation.
        log.textContent = ''; replies = 0;
        d.messages.forEach(function (m) { addMessage(m.role, m.content); if (m.role === 'user') replies++; });
        applyProgress(d.progress, d.ready);
        setStage('chat', { scroll: !!opts.scroll });
        return true;
      }
      showResults(d.report ? 'report' : 'snapshot', { scroll: !!opts.scroll, focus: !!opts.scroll });
      return true;
    });
  }

  function restart() {
    store(TOKEN_KEY, null);
    store(QUIZ_KEY, null);
    state.token = null; state.snapshot = null; state.report = null; state.busy = false;
    state.emailed = false; state.contacted = false; state.step = 0;
    state.answers = { pain: '', team: '', channels: [], tools: [], hours: '', tracking: '', note: '' };
    renderedAt = Date.now();
    setStage('quiz');
    renderQuestion(true);
  }

  function boot() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('internal') === '1') store(INTERNAL_KEY, '1');
    var linkKey = params.get('r');
    var unsub = params.get('unsubscribe');
    if (linkKey || unsub || params.get('internal')) {
      // Keep the key out of the address bar, history and analytics.
      try { history.replaceState(null, '', window.location.pathname + window.location.hash); } catch (e) { /* old browser */ }
    }
    if (linkKey && /^[0-9a-f]{64}$/.test(linkKey)) store(TOKEN_KEY, linkKey);

    // Pick up an unfinished set of quick answers.
    try {
      var saved = JSON.parse(read(QUIZ_KEY) || 'null');
      if (saved && saved.answers) {
        state.answers = saved.answers;
        state.details = saved.details || state.details;
        state.step = Math.min(saved.step || 0, QUESTIONS.length - 1);
        state.firstTap = true;
      }
    } catch (e) { /* ignore */ }
    renderQuestion(false);
    setStage('quiz', { scroll: false });

    if (unsub && /^[0-9a-f]{64}$/.test(unsub)) {
      // Shown above whichever panel is open, so it is seen even when saved results reopen.
      var notice = el('p', 'gc-notice');
      notice.setAttribute('role', 'status');
      root.insertBefore(notice, root.firstChild);
      api('unsubscribe', { token: unsub }, 15000).then(function (r) {
        notice.textContent = r.status === 200 ? 'Done: you will not get any more follow-up emails from the Automation Scoper.' : 'We could not find that subscription. If you still get emails, reply to one and we will stop them.';
      });
    }

    var fromLink = !!linkKey || window.location.hash === '#contact';
    resume({ scroll: fromLink }).then(function (ok) {
      if (ok && window.location.hash === '#contact') {
        var c = document.getElementById('contact');
        if (c) setTimeout(function () { c.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' }); }, 300);
      }
    });
  }

  boot();
})();
