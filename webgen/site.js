// Shared site script: mobile menu, footer year, waitlist form, Zakat calculator.
// Supabase project "pesara". The publishable key is safe in a web page.
const SUPABASE_URL = 'https://xuykevtljyotigeyefok.supabase.co';
const SUPABASE_KEY = 'sb_publishable_cYxPPj6RxNKj09nUwsiChA_p573QO1T';

document.querySelectorAll('.yr').forEach((el) => { el.textContent = new Date().getFullYear(); });

const menuBtn = document.querySelector('.menu-btn');
const nav = document.querySelector('nav.main');
if (menuBtn && nav) {
  menuBtn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
}

function normalizeKenyanPhone(input) {
  const d = input.replace(/\D/g, '');
  const local = d.startsWith('254') ? d.slice(3) : d.startsWith('0') ? d.slice(1) : d;
  return /^[17]\d{8}$/.test(local) ? '254' + local : null;
}

const form = document.getElementById('wl');
if (form) {
  const msg = form.querySelector('.msg');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.elements.fullname.value.trim();
    const phone = normalizeKenyanPhone(form.elements.phone.value);
    if (name.length < 2) { msg.textContent = 'Please enter your name.'; return; }
    if (!phone) { msg.textContent = 'Please enter a Kenyan mobile number, e.g. 0712 345 678.'; return; }
    const button = form.querySelector('button');
    button.disabled = true;
    msg.textContent = 'Sending…';
    try {
      const res = await fetch(SUPABASE_URL + '/rest/v1/waitlist', {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ full_name: name, phone, interest: form.elements.interest.value }),
      });
      // 409 means this number is already on the list, which is fine.
      if (res.ok || res.status === 409) {
        msg.textContent = 'Asante! You are on the list. We will SMS you at launch.';
        form.reset();
      } else {
        msg.textContent = 'Something went wrong. Please try again.';
      }
    } catch {
      msg.textContent = 'No connection. Please try again.';
    }
    button.disabled = false;
  });
}

// Zakat: 2.5% of zakatable wealth held for a lunar year, if it is at or above the nisab.
// Nisab is the value of 85 g of gold or 595 g of silver; the member enters today's price.
const zk = document.getElementById('zakat');
if (zk) {
  const fmt = (n) => 'KSh ' + Math.round(n).toLocaleString('en-KE');
  const val = (name) => Math.max(0, Number(zk.elements[name].value.replace(/[^\d.]/g, '')) || 0);
  const out = document.getElementById('zakat-out');
  const why = document.getElementById('zakat-why');
  const calc = () => {
    const assets = val('cash') + val('savings') + val('stock') + val('owed') + val('gold');
    const net = Math.max(0, assets - val('debts'));
    const basis = zk.elements.basis.value;
    const price = val('price');
    if (!price) { out.textContent = '—'; why.textContent = 'Enter today\'s price per gram to work out the nisab.'; return; }
    const nisab = price * (basis === 'gold' ? 85 : 595);
    if (net < nisab) {
      out.textContent = fmt(0);
      why.textContent = `Your zakatable wealth of ${fmt(net)} is below the nisab of ${fmt(nisab)}, so no Zakat is due.`;
    } else {
      out.textContent = fmt(net * 0.025);
      why.textContent = `2.5% of ${fmt(net)}. The nisab is ${fmt(nisab)} (${basis === 'gold' ? '85 g of gold' : '595 g of silver'}).`;
    }
  };
  zk.addEventListener('input', calc);
  calc();
}
