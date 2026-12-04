// Shared site script: mobile menu, footer year, contact form, Zakat calculator.
// Supabase project "pesara". The publishable key is safe in a web page.
const SUPABASE_URL = 'https://xuykevtljyotigeyefok.supabase.co';
const SUPABASE_KEY = 'sb_publishable_cYxPPj6RxNKj09nUwsiChA_p573QO1T';

const SW_PAGE = document.documentElement.lang === 'sw';
const L = (en, sw) => (SW_PAGE ? sw : en);

document.querySelectorAll('.yr').forEach((el) => { el.textContent = new Date().getFullYear(); });

const menuBtn = document.querySelector('.menu-btn');
const nav = document.querySelector('nav.main');
if (menuBtn && nav) {
  menuBtn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
}

const enquiry = document.getElementById('enquiry');
if (enquiry) {
  const msg = enquiry.querySelector('.msg');
  const v = (n) => enquiry.elements[n].value.trim();
  enquiry.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      full_name: v('fullname'), organisation: v('organisation') || null, email: v('email'),
      phone: v('phone') || null, country: v('country') || null, kind: enquiry.elements.kind.value, message: v('message'),
    };
    if (body.full_name.length < 2) { msg.textContent = L('Please enter your name.', 'Tafadhali andika jina lako.'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) { msg.textContent = L('Please enter a valid email address.', 'Andika barua pepe sahihi.'); return; }
    if (body.message.length < 5) { msg.textContent = L('Please write a short message.', 'Andika ujumbe mfupi.'); return; }
    const button = enquiry.querySelector('button');
    button.disabled = true;
    msg.textContent = L('Sending…', 'Inatuma…');
    try {
      const res = await fetch(SUPABASE_URL + '/rest/v1/enquiries', {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(body),
      });
      if (res.ok) { msg.textContent = L('Thank you. We will reply by email.', 'Asante. Tutajibu kwa barua pepe.'); enquiry.reset(); }
      else { msg.textContent = L('Something went wrong. Please try again.', 'Kuna tatizo. Jaribu tena.'); }
    } catch {
      msg.textContent = L('No connection. Please try again.', 'Hakuna mtandao. Jaribu tena.');
    }
    button.disabled = false;
  });
}

// Zakat: 2.5% of zakatable wealth held for a lunar year, if it is at or above the nisab.
// Nisab is the value of 85 g of gold or 595 g of silver; the member enters today's price.
const zk = document.getElementById('zakat');
if (zk) {
  zk.addEventListener('submit', (e) => e.preventDefault());
  const fmt = (n) => 'KSh ' + Math.round(n).toLocaleString('en-KE');
  const val = (name) => Math.max(0, Number(zk.elements[name].value.replace(/[^\d.]/g, '')) || 0);
  const out = document.getElementById('zakat-out');
  const why = document.getElementById('zakat-why');
  const calc = () => {
    const assets = val('cash') + val('savings') + val('stock') + val('owed') + val('gold');
    const net = Math.max(0, assets - val('debts'));
    const basis = zk.elements.basis.value;
    const price = val('price');
    if (!price) { out.textContent = '—'; why.textContent = L('Enter today\'s price per gram to work out the nisab.', 'Andika bei ya leo kwa gramu ili kuhesabu nisab.'); return; }
    const nisab = price * (basis === 'gold' ? 85 : 595);
    if (net < nisab) {
      out.textContent = fmt(0);
      why.textContent = L(`Your zakatable wealth of ${fmt(net)} is below the nisab of ${fmt(nisab)}, so no Zakat is due.`, `Mali yako ya zakat ${fmt(net)} iko chini ya nisab ya ${fmt(nisab)}, kwa hiyo hakuna Zakat inayodaiwa.`);
    } else {
      out.textContent = fmt(net * 0.025);
      why.textContent = L(`2.5% of ${fmt(net)}. The nisab is ${fmt(nisab)} (${basis === 'gold' ? '85 g of gold' : '595 g of silver'}).`, `2.5% ya ${fmt(net)}. Nisab ni ${fmt(nisab)} (${basis === 'gold' ? 'gramu 85 za dhahabu' : 'gramu 595 za fedha'}).`);
    }
  };
  zk.addEventListener('input', calc);
  calc();
}

// Day / Night / Auto switch in the footer.
const lookBtn = document.querySelector('.theme-btn');
if (lookBtn && window.pesaraLook) {
  const sw = document.documentElement.lang === 'sw';
  const names = sw ? { auto: 'Otomatiki', light: 'Mchana', dark: 'Usiku' } : { auto: 'Auto', light: 'Day', dark: 'Night' };
  const label = () => { lookBtn.textContent = `${sw ? 'Mwonekano' : 'Look'}: ${names[window.pesaraLook.get()]}`; };
  label();
  lookBtn.addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    window.pesaraLook.set(order[(order.indexOf(window.pesaraLook.get()) + 1) % 3]);
    label();
  });
}

// Where a visitor came from: ?utm_source=fb or ?src=sticker, kept for the visit.
const SRC = (() => {
  try {
    const q = new URLSearchParams(location.search);
    const s = (q.get('utm_source') || q.get('src') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    if (s) sessionStorage.setItem('pesara_src', s);
    return sessionStorage.getItem('pesara_src') || (document.referrer && !document.referrer.includes('pesara.ke') ? 'ref-' + new URL(document.referrer).hostname.replace(/^www\./, '').split('.')[0] : 'web');
  } catch { return 'web'; }
})();

// "Get stock for your duka": a lead goes to the nearest field officer, who calls back.
const lead = document.getElementById('lead');
if (lead) {
  const sw = document.documentElement.lang === 'sw';
  const msg = lead.querySelector('.msg');
  const v = (n) => lead.elements[n].value.trim();
  const say = (en, s) => { msg.textContent = sw ? s : en; };
  lead.addEventListener('submit', async (e) => {
    e.preventDefault();
    const digits = v('phone').replace(/\D/g, '');
    if (v('name').length < 2) return say('Please enter your name.', 'Tafadhali andika jina lako.');
    if (!/^(?:254|0)?[17]\d{8}$/.test(digits)) return say('Please enter a Kenyan mobile number, e.g. 0712 345 678.', 'Andika nambari ya simu ya Kenya, mf. 0712 345 678.');
    if (v('area').length < 2) return say('Please enter your area.', 'Tafadhali andika eneo lako.');
    if (v('business').length < 2) return say('Please say what your business is.', 'Tafadhali andika biashara yako.');
    const ksh = Number(v('amount').replace(/\D/g, '')) || 0;
    const button = lead.querySelector('button');
    button.disabled = true;
    say('Sending…', 'Inatuma…');
    msg.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try {
      const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/submit_web_lead', {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_name: v('name'), p_phone: digits, p_area: v('area'), p_business: v('business'),
          p_amount_minor: ksh >= 1000 && ksh <= 300000 ? ksh * 100 : null, p_source: SRC, p_lang: sw ? 'sw' : 'en' }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.member) say('You are already a Pesara member. Open the app or call 0757 241 992.', 'Wewe tayari ni mwanachama wa Pesara. Fungua app au piga 0757 241 992.');
      else if (res.ok) { say('Thank you! A Pesara field officer will call you, usually today. We sent you an SMS.', 'Asante! Afisa wa Pesara atakupigia, mara nyingi leo. Tumekutumia SMS.'); lead.reset(); msg.classList.add('done'); }
      else say(out.message || 'Something went wrong. Please try again or call 0757 241 992.', out.message || 'Kuna tatizo. Jaribu tena au piga 0757 241 992.');
    } catch {
      say('No connection. Please try again.', 'Hakuna mtandao. Jaribu tena.');
    }
    button.disabled = false;
  });
}

// WhatsApp button carries where the visitor came from, so we can count it.
document.querySelectorAll('.wa-btn').forEach((a) => {
  const t = a.dataset.text || '';
  a.href = 'https://wa.me/254757241992?text=' + encodeURIComponent(t + (SRC !== 'web' ? ' (' + SRC + ')' : ''));
});

// Products and prices: the same figures as the app (financing_plans and fee_bands in the database).
const P = [
  { code: 'duka', name: L('Duka Stock', 'Bidhaa za Duka'), min: 1000, max: 200000, dep: 1500, plans: [[2, 1000, L('14 days, 2 weekly payments', 'Siku 14, malipo 2 ya kila wiki')], [4, 1200, L('30 days, 4 weekly payments', 'Siku 30, malipo 4 ya kila wiki')], [12, 2400, L('3 months, 12 weekly payments', 'Miezi 3, malipo 12 ya kila wiki')]] },
  { code: 'asset', name: L('Asset Finance', 'Vifaa vya biashara'), min: 5000, max: 300000, dep: 2000, plans: [[26, 3000, L('6 months, 26 weekly payments', 'Miezi 6, malipo 26 ya kila wiki')], [52, 5000, L('12 months, 52 weekly payments', 'Miezi 12, malipo 52 ya kila wiki')]] },
  { code: 'boda', name: L('Boda Finance', 'Boda ya Pesara'), min: 100000, max: 350000, dep: 1500, plans: [[104, 4500, L('24 months, 104 weekly payments', 'Miezi 24, malipo 104 ya kila wiki')]] },
  { code: 'school', name: L('School Fees', 'Karo ya shule'), min: 2000, max: 50000, dep: 1500, plans: [[12, 2400, L('1 term, 12 weekly payments', 'Muhula 1, malipo 12 ya kila wiki')]] },
];
const BANDS = [[5000, 500], [15000, 1000], [20000, 1500], [30000, 2000], [50000, 3000], [70000, 4000], [Infinity, 5000]];
const ksh = (n) => 'KSh ' + Math.round(n).toLocaleString('en-KE');
// One quote, the same way the app works it out: deposit and fee upfront, then equal weekly payments.
function quote(p, planIndex, cost) {
  const [weeks, bps] = p.plans[planIndex];
  const deposit = Math.round(cost * p.dep / 10000);
  const financed = cost - deposit;
  const markup = Math.round(financed * bps / 10000);
  const owed = financed + markup;
  const fee = BANDS.find((b) => financed <= b[0])[1];
  return { weeks, deposit, financed, markup, owed, fee, weekly: Math.ceil(owed / weeks) };
}

// Price calculator (products page). Same maths as the app (lib/offer.ts) and the fee bands in the database.
const calc = document.getElementById('calc-form');
if (calc) {
  const f = calc.elements;
  const out = (k, v) => document.querySelectorAll(`.quote [data-k="${k}"]`).forEach((el) => { el.textContent = v; });
  P.forEach((p, i) => f.product.add(new Option(p.name, i)));
  const fillPlans = () => {
    const p = P[f.product.value];
    f.plan.innerHTML = '';
    p.plans.forEach((pl, i) => f.plan.add(new Option(pl[2], i)));
    f.plan.value = String(Math.min(1, p.plans.length - 1));
    calc.querySelector('.range').textContent = L(`From ${ksh(p.min)} to ${ksh(p.max)}.`, `Kuanzia ${ksh(p.min)} hadi ${ksh(p.max)}.`);
  };
  const run = () => {
    const p = P[f.product.value];
    let cost = Number(String(f.amount.value).replace(/[^0-9]/g, '')) || 0;
    const ok = cost >= p.min && cost <= p.max;
    if (!ok) { ['cost', 'deposit', 'fee', 'financed', 'markup', 'owed', 'weekly'].forEach((k) => out(k, '–')); out('weeks', ''); calc.querySelector('.range').classList.add('warn'); return; }
    calc.querySelector('.range').classList.remove('warn');
    const q = quote(p, f.plan.value, cost);
    const { deposit, fee, financed, markup, owed } = q;
    out('cost', ksh(cost)); out('deposit', ksh(deposit)); out('fee', ksh(fee)); out('financed', ksh(financed));
    out('markup', ksh(markup)); out('owed', ksh(owed));
    out('weekly', ksh(q.weekly));
    out('weeks', L(` a week for ${q.weeks} weeks`, ` kwa wiki, wiki ${q.weeks}`));
  };
  f.product.addEventListener('change', () => {
    fillPlans();
    const p = P[f.product.value];
    const n = Number(String(f.amount.value).replace(/[^0-9]/g, '')) || 0;
    if (n < p.min || n > p.max) f.amount.value = String(Math.min(p.max, Math.max(p.min, p.code === 'boda' ? 200000 : n)));
    run();
  });
  f.plan.addEventListener('change', run);
  f.amount.addEventListener('input', run);
  calc.addEventListener('submit', (e) => e.preventDefault());
  fillPlans(); run();
}

// "Do I qualify?" (home page): which product fits and roughly what it costs. A guide only, never an approval.
const qual = document.getElementById('qualify');
if (qual) {
  const box = document.querySelector('.verdict');
  const put = (k, v) => { box.querySelector(`[data-v="${k}"]`).textContent = v; };
  const NEED = [
    { p: 0, plan: 1, biz: L('Shop (duka)', 'Duka') },
    { p: 1, plan: 0, biz: L('Equipment: fridge, solar, tools', 'Vifaa: friji, sola, zana') },
    { p: 2, plan: 0, biz: L('Boda or tuk-tuk', 'Boda au tuk-tuk') },
    { p: 3, plan: 0, biz: L('School fees', 'Karo ya shule') },
  ];
  const run = () => {
    const need = NEED[Number(qual.elements.need.value)];
    const age = Number(qual.elements.age.value);
    const p = P[need.p];
    const cost = Number(String(qual.elements.amount.value).replace(/[^0-9]/g, '')) || 0;
    const cta = box.querySelector('[data-v="cta"]');
    cta.dataset.biz = need.biz; cta.dataset.amount = cost ? String(cost) : '';
    if (age === 0) {
      put('title', L('Start with a chama', 'Anza na chama'));
      put('body', L('Pesara finances businesses that are already running. Join or keep saving with a chama, and an officer can tell you when you are ready.', 'Pesara inafadhili biashara ambazo tayari zinaendelea. Jiunge au endelea kuweka akiba na chama, na afisa atakuambia ukiwa tayari.'));
      put('price', ''); return;
    }
    if (cost < p.min || cost > p.max) {
      put('title', L(`${p.name}: ${ksh(p.min)} to ${ksh(p.max)}`, `${p.name}: ${ksh(p.min)} hadi ${ksh(p.max)}`));
      put('body', cost > p.max ? L('That is above the largest amount. An officer can help you split it or start smaller.', 'Hicho ni zaidi ya kiwango cha juu. Afisa anaweza kukusaidia kugawa au kuanza na kidogo.') : L('Enter an amount in that range to see a price.', 'Weka kiasi ndani ya kiwango hicho kuona bei.'));
      put('price', ''); return;
    }
    const q = quote(p, need.plan, cost);
    put('title', age === 1 ? L(`${p.name} may fit, with a guarantor`, `${p.name} inaweza kufaa, ukiwa na mdhamini`) : L(`${p.name} looks like a good fit`, `${p.name} inaonekana kukufaa`));
    put('body', age === 1
      ? L('Your business is new, so an officer will look at your chama or a guarantor. Here is roughly what it would cost:', 'Biashara yako ni mpya, kwa hivyo afisa ataangalia chama chako au mdhamini. Hii ni takriban gharama:')
      : L('Here is roughly what it would cost:', 'Hii ni takriban gharama:'));
    put('price', L(`${ksh(q.deposit + q.fee)} upfront, then ${ksh(q.weekly)} a week for ${q.weeks} weeks`, `${ksh(q.deposit + q.fee)} mwanzoni, kisha ${ksh(q.weekly)} kwa wiki, wiki ${q.weeks}`));
  };
  qual.addEventListener('change', run);
  qual.addEventListener('input', run);
  qual.addEventListener('submit', (e) => e.preventDefault());
  // "Ask an officer to call me" fills in the call-back form below.
  box.querySelector('[data-v="cta"]').addEventListener('click', (e) => {
    const lf = document.getElementById('lead');
    if (!lf) return;
    lf.elements.business.value = e.currentTarget.dataset.biz || '';
    if (e.currentTarget.dataset.amount) lf.elements.amount.value = e.currentTarget.dataset.amount;
    setTimeout(() => lf.elements.name.focus(), 400);
  });
  run();
}

// On phones: call, WhatsApp and "call me back" always one tap away at the bottom of every page.
(() => {
  const sw = SW_PAGE;
  const home = sw ? '/sw/' : '/';
  const onHome = !!document.getElementById('lead');
  const bar = document.createElement('nav');
  bar.className = 'quickbar';
  bar.setAttribute('aria-label', sw ? 'Wasiliana haraka' : 'Quick contact');
  const wa = 'https://wa.me/254757241992?text=' + encodeURIComponent((sw ? 'Habari Pesara, nahitaji stock.' : 'Hello Pesara, I need stock.') + (SRC !== 'web' ? ' (' + SRC + ')' : ''));
  bar.innerHTML =
    `<a href="tel:+254757241992"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/></svg>${sw ? 'Piga simu' : 'Call'}</a>` +
    `<a href="${wa}" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zm4.1 10.9c-.2-.1-1.3-.7-1.5-.7-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6 6 0 0 1-3-2.6c-.2-.4.2-.4.6-1.3.1-.2 0-.3 0-.4l-.7-1.6c-.2-.4-.4-.4-.5-.4h-.4c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 1.9s.8 2.2.9 2.3c.1.2 1.6 2.5 4 3.5 1.5.6 2 .7 2.8.6.4-.1 1.3-.5 1.5-1.1.2-.5.2-1 .1-1.1l-.5-.4z"/></svg>WhatsApp</a>` +
    `<a class="main" href="${onHome ? '#join' : home + '#join'}">${sw ? 'Nipigie' : 'Call me back'}</a>`;
  document.body.appendChild(bar);
  document.body.classList.add('has-quickbar');
  // Get out of the way while the call-back form is on screen.
  const form = document.getElementById('lead');
  if (form && 'IntersectionObserver' in window) {
    new IntersectionObserver((es) => es.forEach((e) => bar.classList.toggle('away', e.isIntersecting))).observe(form);
  }
})();

// Our record so far: live totals from the app (clients only, no names). Stays hidden until the first client has paid in full.
const record = document.getElementById('record');
if (record) {
  fetch(SUPABASE_URL + '/rest/v1/rpc/public_track_record', {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: '{}',
  }).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d || !d.paid_in_full) return;
    record.querySelectorAll('[data-k]').forEach((el) => {
      const v = d[el.dataset.k];
      if (v == null) { el.closest('.card').remove(); return; }
      el.textContent = Number(v).toLocaleString('en-KE') + (el.hasAttribute('data-pct') ? '%' : '');
    });
    const asof = record.querySelector('[data-asof]');
    if (asof) asof.textContent = L('Updated daily from Pesara\'s own books.', 'Inasasishwa kila siku kutoka kwa vitabu vya Pesara.');
    record.hidden = false;
  }).catch(() => {});
}
