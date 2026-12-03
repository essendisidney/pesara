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
    try {
      const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/submit_web_lead', {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_name: v('name'), p_phone: digits, p_area: v('area'), p_business: v('business'),
          p_amount_minor: ksh >= 1000 && ksh <= 300000 ? ksh * 100 : null, p_source: SRC, p_lang: sw ? 'sw' : 'en' }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.member) say('You are already a Pesara member. Open the app or call 0757 241 992.', 'Wewe tayari ni mwanachama wa Pesara. Fungua app au piga 0757 241 992.');
      else if (res.ok) { say('Thank you! A Pesara field officer will call you, usually today. We sent you an SMS.', 'Asante! Afisa wa Pesara atakupigia, mara nyingi leo. Tumekutumia SMS.'); lead.reset(); }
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
