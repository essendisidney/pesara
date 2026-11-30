"""Builds the static pesara.ke site: shared header and footer, one HTML file per page."""
from pathlib import Path

OUT = Path("/home/claude/web")
SITE = "https://pesara.ke"

NAV = [
    ("index.html", "Home"),
    ("how-it-works.html", "How it works"),
    ("shariah.html", "Shariah"),
    ("fees.html", "Fees"),
    ("zakat.html", "Zakat calculator"),
    ("faq.html", "FAQ"),
    ("about.html", "About"),
]

HEAD = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:type" content="website">
<link rel="icon" href="logo.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="site.css">
</head>
<body>
<header>
  <div class="wrap">
    <a class="brand" href="index.html"><img src="logo.svg" alt="">PESARA</a>
    <nav class="main" aria-label="Main">{nav}</nav>
    <button class="menu-btn" aria-expanded="false" aria-label="Menu">Menu</button>
    <a class="btn" href="index.html#waitlist">Join the waitlist</a>
  </div>
</header>
<main>
"""

FOOT = """</main>
<footer>
  <div class="wrap">
    <div class="cols">
      <div>
        <a class="brand" href="index.html" style="margin-bottom:14px"><img src="logo.svg" alt="">PESARA</a>
        <p>Chamas, dukas and fair trade, in one app. Guided by Shariah principles. Built in Nairobi.</p>
      </div>
      <div>
        <h4>Products</h4>
        <a href="how-it-works.html#chamas">Chamas and groups</a>
        <a href="how-it-works.html#duka">Duka Stock</a>
        <a href="how-it-works.html#qard">Qard Hasan</a>
      </div>
      <div>
        <h4>Trust</h4>
        <a href="shariah.html">Shariah governance</a>
        <a href="fees.html">Fees</a>
        <a href="zakat.html">Zakat calculator</a>
      </div>
      <div>
        <h4>Company</h4>
        <a href="about.html">About Pesara</a>
        <a href="faq.html">FAQ</a>
        <a href="index.html#waitlist">Join the waitlist</a>
      </div>
    </div>
    <div class="base">
      <span>© <span class="yr"></span> Pesara Limited · Nairobi, Kenya</span>
      <span>pesara.ke</span>
    </div>
  </div>
</footer>
<script src="site.js"></script>
</body>
</html>
"""

WAITLIST = """
<section id="waitlist">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Be first in line</div>
      <h2>Join the waitlist</h2>
      <p class="muted">We will SMS you when the app is ready to download. We only use your number to tell you about Pesara.</p>
    </div>
    <form id="wl" novalidate>
      <label>Your name<input name="fullname" required maxlength="80" autocomplete="name"></label>
      <label>Phone number<input name="phone" required inputmode="tel" placeholder="0712 345 678" autocomplete="tel"></label>
      <label>I'm interested in
        <select name="interest">
          <option value="chama">Running a chama or group</option>
          <option value="duka">Stock for my duka</option>
          <option value="both">Both</option>
        </select>
      </label>
      <button class="btn" type="submit">Join the waitlist</button>
      <div class="msg" role="status"></div>
    </form>
  </div>
</section>
"""

PAGES = {}

PAGES["index.html"] = ("Pesara: your chama and your duka, in one app",
"Pesara helps chamas manage money together and helps duka owners restock on fair terms agreed upfront. No interest. Guided by Shariah principles. Built in Kenya.",
"""
<div class="hero">
  <div class="wrap">
    <div>
      <div class="eyebrow">The Pesara app is coming soon</div>
      <h1>Your chama and your duka, in one app.</h1>
      <p class="lead">Save with your group, restock your shop and pay over M-Pesa. Every price is agreed before you say yes, and it never grows. No interest, ever.</p>
      <div class="actions">
        <a class="btn" href="#waitlist">Join the waitlist</a>
        <a class="btn ghost" href="how-it-works.html">See how it works</a>
      </div>
      <div class="trust">
        <span>No interest</span><span>No late penalties</span><span>Price fixed upfront</span><span>Payments over M-Pesa</span>
      </div>
    </div>
    <div class="phone" aria-hidden="true">
      <span class="pill">Duka Stock · 30 days</span>
      <div class="big">KSh 19,040</div>
      <div class="cap">Total price, agreed on day one</div>
      <div class="row"><span>Stock from your supplier</span><b>KSh 20,000</b></div>
      <div class="row"><span>Paid upfront</span><b>KSh 5,000</b></div>
      <div class="row"><span>Weekly, every Friday</span><b>KSh 4,760</b></div>
      <div class="row" style="border:0"><span>If you pay late</span><b>No extra charge</b></div>
    </div>
  </div>
</div>

<section>
  <div class="wrap">
    <div class="eyebrow">What Pesara does</div>
    <h2>Built for how Kenyans already save and trade</h2>
    <p class="muted" style="max-width:40em">Chamas and dukas keep this country moving. Pesara gives them clean records, fair terms and payments over M-Pesa.</p>
    <div class="grid3" style="margin-top:32px">
      <div class="card">
        <h3>Chamas and groups</h3>
        <ul>
          <li>Every member sees every contribution and payout</li>
          <li>SMS reminders before contribution day</li>
          <li>Roles for chair, treasurer and secretary</li>
        </ul>
        <a class="more" href="how-it-works.html#chamas">How chamas work →</a>
      </div>
      <div class="card">
        <h3>Duka Stock</h3>
        <ul>
          <li>Tell us the stock you need and your supplier</li>
          <li>Pesara buys it and sells it to you at a fixed price</li>
          <li>Pay weekly over 2 or 4 weeks</li>
        </ul>
        <a class="more" href="how-it-works.html#duka">How Duka Stock works →</a>
      </div>
      <div class="card">
        <h3>Qard Hasan</h3>
        <ul>
          <li>For chama members who have saved for 3 months</li>
          <li>You pay back exactly what you received</li>
          <li>12 small weekly payments</li>
        </ul>
        <a class="more" href="how-it-works.html#qard">How Qard Hasan works →</a>
      </div>
    </div>
  </div>
</section>

<section class="light">
  <div class="wrap">
    <div class="eyebrow">Fair by design</div>
    <h2>Four promises we build into every product</h2>
    <div class="grid4" style="margin-top:32px">
      <div class="card"><h3>No interest</h3><p class="muted">We never charge interest. Duka Stock is a sale of real goods. Qard Hasan is repaid at face value.</p></div>
      <div class="card"><h3>Price fixed upfront</h3><p class="muted">You see the full price and every payment before you agree. It does not change.</p></div>
      <div class="card"><h3>No late penalties</h3><p class="muted">If you fall behind, we talk and agree a new plan. We do not add charges.</p></div>
      <div class="card"><h3>Real goods</h3><p class="muted">Every Duka Stock deal is tied to stock delivered to a real shop. We pay your supplier directly.</p></div>
    </div>
    <div class="actions"><a class="btn ghost" href="shariah.html">Read our Shariah approach</a><a class="btn ghost" href="fees.html">See every fee</a></div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="eyebrow">Getting started</div>
    <h2>Four steps</h2>
    <div class="grid4" style="margin-top:32px">
      <div class="card step"><b>1</b>Sign up with your phone number and set a PIN.</div>
      <div class="card step"><b>2</b>Confirm your ID and pay the one-off KSh 900 Starter Pack.</div>
      <div class="card step"><b>3</b>Join your chama or register your duka.</div>
      <div class="card step"><b>4</b>Save, restock and pay over M-Pesa, with a record of every shilling.</div>
    </div>
  </div>
</section>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Tools for every member</div>
      <h2>Work out your Zakat in a minute</h2>
      <p class="muted">Our free calculator counts your cash, savings, shop stock and money owed to you, checks the nisab and shows what is due.</p>
      <a class="btn" href="zakat.html">Open the Zakat calculator</a>
    </div>
    <div class="card">
      <h3>Built in Nairobi by people who have run banks' systems</h3>
      <p class="muted">Pesara's founder has spent more than 15 years implementing core banking systems across over 50 institutions in East Africa.</p>
      <a class="more" href="about.html">About Pesara →</a>
    </div>
  </div>
</section>
""" + WAITLIST)

PAGES["how-it-works.html"] = ("How Pesara works: chamas, Duka Stock and Qard Hasan",
"How Pesara's chama tools, Duka Stock (Murabaha) and Qard Hasan work, step by step, with worked examples.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">How it works</div>
    <h1>Simple products, explained in full</h1>
    <p class="lead">Each Pesara product uses a contract that Islamic finance has used for centuries. Here is how each one works, with real numbers.</p>
  </div>
</div>

<section id="join">
  <div class="wrap">
    <div class="eyebrow">Joining Pesara</div>
    <h2>Open your account</h2>
    <ol class="flow" style="max-width:720px;margin-top:24px">
      <li><b>Sign up with your phone.</b> We send a code by SMS. You then set a 4-digit PIN. You can also unlock with your fingerprint.</li>
      <li><b>Confirm who you are.</b> Add your ID details and a photo, so everyone you deal with knows who they are dealing with.</li>
      <li><b>Pay the Starter Pack.</b> A one-off KSh 900, paid over M-Pesa. It covers registration, your Passbook and your group's Group Book.</li>
      <li><b>Get your member number.</b> Once we review your details, you get a Pesara member number and can join a chama or register your duka.</li>
    </ol>
  </div>
</section>

<section id="chamas">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Chamas and groups</div>
      <h2>Your group's money, on one clear record</h2>
      <p class="muted">Pesara keeps the books for your chama. Your group's savings stay in your group's own account. Pesara does not hold them.</p>
    </div>
    <div class="card">
      <ul>
        <li>Every member sees every contribution and every payout</li>
        <li>SMS reminders before contribution day</li>
        <li>Roles for chair, treasurer and secretary</li>
        <li>Statements the whole group can trust</li>
        <li>Your saving record helps you qualify for Duka Stock and Qard Hasan</li>
      </ul>
    </div>
  </div>
</section>

<section id="duka" class="light">
  <div class="wrap">
    <div class="eyebrow">Duka Stock · Murabaha</div>
    <h2>We buy your stock, then sell it to you at a fixed price</h2>
    <p class="muted" style="max-width:44em">Murabaha is a cost-plus sale. Pesara buys the goods from your supplier, so we own them first. We then sell them to you for the cost plus a markup we tell you upfront. The price is fixed the day you agree, and it never grows, even if you pay late.</p>
    <div class="grid2" style="margin-top:32px">
      <div>
        <ol class="flow">
          <li>In the app, list the stock you need and your supplier.</li>
          <li>We send you an offer: the price, the deposit, the processing fee and every weekly payment.</li>
          <li>You accept and pay the deposit and processing fee over M-Pesa.</li>
          <li>Pesara pays your supplier directly. The stock is ours, then yours.</li>
          <li>Your supplier delivers. You confirm in the app.</li>
          <li>You pay weekly, every Friday by 6pm.</li>
        </ol>
        <p class="note small" style="margin-top:24px">You can get stock worth up to 5 times your savings with your chama, and your chama stands as your guarantor.</p>
      </div>
      <div class="card">
        <h3>Example: Mary's 30-day restock</h3>
        <div class="table-wrap"><table class="table">
          <tr><td>Stock from her supplier</td><td class="num">KSh 20,000</td></tr>
          <tr><td>Deposit (15%), paid upfront</td><td class="num">KSh 3,000</td></tr>
          <tr><td>Processing fee, paid upfront</td><td class="num">KSh 2,000</td></tr>
          <tr><td>Amount Pesara finances</td><td class="num">KSh 17,000</td></tr>
          <tr><td>Markup (12% for 30 days)</td><td class="num">KSh 2,040</td></tr>
          <tr class="total"><td>Mary pays after delivery</td><td class="num">KSh 19,040</td></tr>
          <tr><td>4 weekly payments, Fridays</td><td class="num">KSh 4,760</td></tr>
        </table></div>
        <p class="muted small" style="margin-top:12px">Choose 14 days instead and the markup is 10%, paid in 2 weekly payments.</p>
      </div>
    </div>
  </div>
</section>

<section id="qard">
  <div class="wrap">
    <div class="eyebrow">Qard Hasan</div>
    <h2>Interest-free help for members who save</h2>
    <p class="muted" style="max-width:44em">Qard Hasan means a good loan. You pay back exactly what you received, nothing more. It is for chama members who have saved for at least 3 months.</p>
    <div class="grid2" style="margin-top:32px">
      <div>
        <ol class="flow">
          <li>Show 3 months of saving with your chama.</li>
          <li>Name two guarantors: your chama treasurer and a member of your household.</li>
          <li>Pay the flat processing fee upfront. It is the same for every amount.</li>
          <li>Receive the money and pay it back in 12 weekly payments.</li>
        </ol>
        <p class="note small" style="margin-top:24px">You can ask for up to 5 times your savings. KSh 4,000 saved qualifies for up to KSh 20,000.</p>
      </div>
      <div class="card">
        <h3>Example: KSh 20,000 over 12 weeks</h3>
        <div class="table-wrap"><table class="table">
          <tr><td>Amount received</td><td class="num">KSh 20,000</td></tr>
          <tr><td>Interest or markup</td><td class="num">KSh 0</td></tr>
          <tr><td>Processing fee, paid upfront</td><td class="num">KSh 1,000</td></tr>
          <tr class="total"><td>Total paid back</td><td class="num">KSh 20,000</td></tr>
          <tr><td>12 weekly payments</td><td class="num">about KSh 1,667</td></tr>
        </table></div>
        <p class="muted small" style="margin-top:12px">The fee covers the real cost of setting up and running your payments. It does not grow with the amount.</p>
      </div>
    </div>
  </div>
</section>
""" + WAITLIST)

PAGES["shariah.html"] = ("Shariah governance at Pesara",
"How Pesara designs its products to Shariah principles: the contracts we use, what we never do, and how our Shariah governance is being set up.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Shariah governance</div>
    <h1>Halal by design, checked in the open</h1>
    <p class="lead">We want you to be able to check our work, not just take our word. This page sets out the contracts we use, the rules we follow and where our governance stands today.</p>
  </div>
</div>

<section>
  <div class="wrap">
    <div class="eyebrow">The contracts we use</div>
    <h2>Two contracts, each used for its proper purpose</h2>
    <div class="grid2" style="margin-top:32px">
      <div class="card">
        <h3>Murabaha (cost-plus sale)</h3>
        <p class="muted">Used for Duka Stock. Pesara buys real goods and owns them before selling them to you. The cost and our markup are disclosed upfront and fixed. The markup is profit on a sale, not a charge for time.</p>
      </div>
      <div class="card">
        <h3>Qard Hasan (benevolent loan)</h3>
        <p class="muted">Used for members who need help. You repay exactly what you received. We charge one flat fee for the real cost of the service, the same whatever the amount, so it cannot become interest.</p>
      </div>
    </div>
  </div>
</section>

<section class="light">
  <div class="wrap">
    <div class="eyebrow">Our rules</div>
    <h2>What we always do, and what we never do</h2>
    <div class="grid2" style="margin-top:32px">
      <div class="card">
        <h3>We always</h3>
        <ul>
          <li>Own the goods before we sell them to you</li>
          <li>Pay your supplier directly for real stock</li>
          <li>Show the full price and every payment before you agree</li>
          <li>Keep processing fees flat and paid upfront, never taken out of what you receive</li>
          <li>Leave group savings in the group's own account</li>
          <li>Keep a permanent record of every shilling that cannot be edited</li>
        </ul>
      </div>
      <div class="card">
        <h3>We never</h3>
        <ul>
          <li>Charge interest</li>
          <li>Raise the price after you agree</li>
          <li>Add penalties when you pay late</li>
          <li>Sell goods we do not own</li>
          <li>Finance anything forbidden, such as alcohol, tobacco or gambling</li>
          <li>Charge a Qard Hasan fee that grows with the amount</li>
        </ul>
      </div>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="eyebrow">Where we stand</div>
    <h2>Our governance, honestly</h2>
    <p class="muted" style="max-width:44em">Pesara is not yet live. We will not launch a product until it has been reviewed by an independent Shariah Supervisory Board. We will publish each item below as it is completed.</p>
    <div class="table-wrap" style="margin-top:24px"><table class="table">
      <tr><th>Item</th><th>Status</th></tr>
      <tr><td>Independent Shariah Supervisory Board</td><td>Being appointed. Members' names and qualifications will be published here.</td></tr>
      <tr><td>Product review and rulings (fatwa) for Duka Stock and Qard Hasan</td><td>To follow the board's appointment. Rulings will be published here.</td></tr>
      <tr><td>Annual Shariah review of how products actually run</td><td>Will start in the first year of operation.</td></tr>
      <tr><td>Regulatory registrations</td><td>In progress ahead of launch.</td></tr>
      <tr><td>Registration with the Office of the Data Protection Commissioner</td><td>In progress ahead of launch.</td></tr>
    </table></div>
    <p class="note small" style="margin-top:24px">Our fees and terms are proposed until the board approves them. If the board asks for changes, we will make them before launch.</p>
  </div>
</section>
""")

PAGES["fees.html"] = ("Pesara fees: every charge, in full",
"Every Pesara fee in one place: the Starter Pack, processing fees, Duka Stock markups and the Qard Hasan fee. No interest and no late penalties.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Fees</div>
    <h1>Every charge, in one place</h1>
    <p class="lead">There are no other fees. Whatever you are charged appears in the app before you agree.</p>
    <p class="note small">Proposed pricing. Final once approved by our Shariah Supervisory Board.</p>
  </div>
</div>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Joining</div>
      <h2>Starter Pack: KSh 900, once</h2>
      <p class="muted">Paid once when you join, over M-Pesa. It is not refundable.</p>
    </div>
    <div class="card"><div class="table-wrap"><table class="table">
      <tr><td>Registration</td><td class="num">KSh 600</td></tr>
      <tr><td>Your Passbook</td><td class="num">KSh 100</td></tr>
      <tr><td>Your group's Group Book</td><td class="num">KSh 200</td></tr>
      <tr class="total"><td>Total</td><td class="num">KSh 900</td></tr>
    </table></div></div>
  </div>
</section>

<section class="light">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Duka Stock</div>
      <h2>Markup and processing fee</h2>
      <p class="muted">The markup is our profit on the sale. It is fixed on day one and built into your weekly payments. The processing fee is paid upfront with your 15% deposit, before we pay your supplier. It is never taken out of your stock.</p>
      <div class="table-wrap" style="margin-top:24px"><table class="table">
        <tr><th>Plan</th><th class="num">Markup</th><th class="num">Payments</th></tr>
        <tr><td>14 days</td><td class="num">10%</td><td class="num">2 weekly</td></tr>
        <tr><td>30 days</td><td class="num">12%</td><td class="num">4 weekly</td></tr>
      </table></div>
      <p class="muted small" style="margin-top:12px">The markup is worked out on the amount we finance: the stock cost minus your deposit.</p>
    </div>
    <div class="card">
      <h3>Processing fee by amount financed</h3>
      <div class="table-wrap"><table class="table">
        <tr><th>Amount financed</th><th class="num">Fee</th></tr>
        <tr><td>Up to KSh 15,000</td><td class="num">KSh 1,000</td></tr>
        <tr><td>KSh 15,001 – 30,000</td><td class="num">KSh 2,000</td></tr>
        <tr><td>KSh 30,001 – 50,000</td><td class="num">KSh 3,000</td></tr>
        <tr><td>KSh 50,001 – 70,000</td><td class="num">KSh 4,000</td></tr>
        <tr><td>KSh 70,001 and above</td><td class="num">KSh 5,000</td></tr>
      </table></div>
      <p class="muted small" style="margin-top:12px">KSh 5,000 is the most you will ever pay.</p>
    </div>
  </div>
</section>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Qard Hasan</div>
      <h2>One flat fee, whatever the amount</h2>
      <p class="muted">No interest and no markup. One processing fee of KSh 1,000, paid upfront. It stays the same whether you receive KSh 5,000 or KSh 50,000.</p>
    </div>
    <div class="card">
      <h3>What we never charge</h3>
      <ul>
        <li>Interest</li>
        <li>Late payment penalties</li>
        <li>Fees taken out of what you receive</li>
        <li>Charges for paying early</li>
      </ul>
    </div>
  </div>
</section>
""")

PAGES["zakat.html"] = ("Zakat calculator | Pesara",
"Free Zakat calculator for Kenyan households and duka owners. Counts cash, chama savings, shop stock and money owed to you, and checks the nisab.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Free tool</div>
    <h1>Zakat calculator</h1>
    <p class="lead">Zakat is 2.5% of the wealth you have held for a full lunar year, once it reaches the nisab. Enter what you have today in shillings.</p>
  </div>
</div>

<section class="light">
  <div class="wrap grid2">
    <form id="zakat" onsubmit="return false" style="max-width:none">
      <label>Cash at home and on M-Pesa<input name="cash" inputmode="numeric" placeholder="0"></label>
      <label>Bank, SACCO and chama savings<input name="savings" inputmode="numeric" placeholder="0"></label>
      <label>Value of your shop stock, at cost<input name="stock" inputmode="numeric" placeholder="0"></label>
      <label>Money people owe you and will repay<input name="owed" inputmode="numeric" placeholder="0"></label>
      <label>Gold and silver you own, at today's value<input name="gold" inputmode="numeric" placeholder="0"></label>
      <label>Debts you must pay now, such as this month's stock payments<input name="debts" inputmode="numeric" placeholder="0"></label>
      <label>Work out the nisab from
        <select name="basis">
          <option value="silver">Silver: 595 g (lower, more people pay)</option>
          <option value="gold">Gold: 85 g</option>
        </select>
      </label>
      <label>Today's price per gram, in KSh<input name="price" inputmode="decimal" placeholder="Check today's price"></label>
    </form>
    <div>
      <div class="card" style="position:sticky;top:96px">
        <div class="eyebrow">Zakat due</div>
        <div class="result" id="zakat-out">—</div>
        <p class="muted" id="zakat-why" style="margin-top:8px"></p>
        <p class="note small" style="margin-top:16px">This is a guide. Your home, car, shop fittings and personal items are not counted. For your own case, ask a scholar you trust.</p>
      </div>
    </div>
  </div>
</section>
""")

FAQ = [
    ("Is Pesara halal?", "We design every product to Shariah principles: Duka Stock is a Murabaha sale of real goods, and Qard Hasan is repaid at face value. We will not launch a product until an independent Shariah Supervisory Board has reviewed it. See <a href=\"shariah.html\">Shariah governance</a>."),
    ("How is the Duka Stock markup different from interest?", "Interest is charged on money over time and grows when you pay late. Our markup is profit on a sale: we buy the goods first, then sell them to you at a price fixed on day one. It never changes, whatever happens later."),
    ("What happens if I pay late?", "We do not add any charge. We will call you, find out what happened and agree a new payment plan. Your chama, as your guarantor, may also help."),
    ("Why do I pay a processing fee?", "It covers the real cost of checking your request, paying your supplier and running your payments. It is paid upfront and never taken out of your stock or money."),
    ("Does Pesara hold my chama's savings?", "No. Your group's savings stay in your group's own account. Pesara keeps the records and checks savings when you ask for Duka Stock or Qard Hasan."),
    ("How much can I get?", "Up to 5 times your savings. For example, KSh 2,000 saved qualifies for up to KSh 10,000."),
    ("Who can be a guarantor?", "For Duka Stock, your chama. For Qard Hasan, your chama treasurer and a member of your household."),
    ("When are payments due?", "Every Friday by 6pm, over M-Pesa. The app reminds you by SMS."),
    ("Who do you pay for my stock?", "We pay your supplier directly. The money never passes through your hands, and your supplier knows the stock is coming."),
    ("Is my data safe?", "We collect only what we need, store it encrypted and never sell it. We are registering with the Office of the Data Protection Commissioner ahead of launch."),
    ("When does the app launch?", "Soon. <a href=\"index.html#waitlist\">Join the waitlist</a> and we will SMS you when it is ready to download."),
]

PAGES["faq.html"] = ("Questions about Pesara",
"Answers to common questions about Pesara: Shariah compliance, Duka Stock markup, late payments, fees, savings and guarantors.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">FAQ</div>
    <h1>Questions people ask us</h1>
  </div>
</div>
<section>
  <div class="wrap narrow">
""" + "".join(f"    <details><summary>{q}</summary><p>{a}</p></details>\n" for q, a in FAQ) + """  </div>
</section>
""" + WAITLIST)

PAGES["about.html"] = ("About Pesara",
"Pesara Limited is a Kenyan company building fair, Shariah-guided tools for chamas and duka owners. Founded by Sidney Essendi.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">About Pesara</div>
    <h1>Fair tools for the people who keep Kenya trading</h1>
    <p class="lead">Chamas and dukas move billions of shillings a year on trust and handwritten books. Pesara gives them clear records, fair terms and payments over M-Pesa, built on principles they can believe in.</p>
  </div>
</div>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Our company</div>
      <h2>Pesara Limited</h2>
      <p class="muted">A Kenyan company based in Nairobi. We are completing our regulatory registrations ahead of launch and registering with the Office of the Data Protection Commissioner.</p>
      <p class="muted">Our books are kept to banking standards: double entry, every shilling recorded once, and a permanent history that cannot be edited.</p>
    </div>
    <div class="card">
      <h3>Sidney Essendi</h3>
      <p class="eyebrow" style="margin-bottom:10px">Founder</p>
      <p class="muted">More than 15 years implementing core banking systems across over 50 institutions in East Africa. Former Head of ICT at Faulu Microfinance Bank.</p>
    </div>
  </div>
</section>
""" + WAITLIST)


def nav_html(current: str) -> str:
    return "".join(
        f'<a href="{href}"{" aria-current=\"page\"" if href == current else ""}>{label}</a>'
        for href, label in NAV
    )


for name, (title, desc, body) in PAGES.items():
    url = SITE + "/" if name == "index.html" else f"{SITE}/{name.removesuffix('.html')}"
    html = HEAD.format(title=title, desc=desc, url=url, nav=nav_html(name)) + body + FOOT
    (OUT / name).write_text(html, encoding="utf-8")

for f in ("site.css", "site.js"):
    (OUT / f).write_text((Path(__file__).parent / f).read_text(encoding="utf-8"), encoding="utf-8")

urls = "".join(
    f"<url><loc>{SITE}/{'' if n == 'index.html' else n.removesuffix('.html')}</loc></url>" for n in PAGES
)
(OUT / "sitemap.xml").write_text(
    f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n',
    encoding="utf-8",
)
(OUT / "vercel.json").write_text('{"cleanUrls": true}\n', encoding="utf-8")
print("built", ", ".join(PAGES))
