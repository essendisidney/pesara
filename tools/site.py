import sys
sys.exit("RETIRED (3 Dec 2026): web/*.html is now edited directly and is newer than this generator. Running it would undo the products page, photos, calculator and design. Edit web/ instead.")  # RETIRED
"""Builds the static pesara.ke site into web/: shared header and footer, one HTML file per page.

Run: python3 tools/site.py
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web"
SITE = "https://pesara.ke"
APP = "https://app.pesara.ke"

NAV = [
    ("index.html", "Home"),
    ("how-it-works.html", "How it works"),
    ("shariah.html", "Shariah"),
    ("fees.html", "Fees"),
    ("zakat.html", "Zakat"),
    ("about.html", "About"),
    ("contact.html", "Contact"),
]

HEAD = """<!DOCTYPE html>
<html lang="{lang}">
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
<meta property="og:site_name" content="Pesara">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#F4F5F1">
<script src="/theme.js"></script>
{alternates}<link rel="icon" href="/logo.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..600&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/site.css">
{extra}</head>
<body>
<a class="skip" href="#main">{skip}</a>
<header>
  <div class="wrap">
    <a class="brand" href="{home}"><img src="/logo.svg" alt="">PESARA</a>
    <nav class="main" aria-label="Main">{nav}</nav>
    <a class="lang" href="{switch_url}" hreflang="{switch_lang}" lang="{switch_lang}">{switch}</a>
    <button class="menu-btn" aria-expanded="false" aria-label="{menu}">{menu}</button>
    <a class="btn" href="{app}">{open_app}</a>
  </div>
</header>
<main id="main">
"""

FOOT = """</main>
<footer>
  <div class="wrap">
    <div class="cols">
      <div>
        <a class="brand" href="index.html" style="margin-bottom:14px"><img src="/logo.svg" alt="">PESARA</a>
        <p>Shariah-compliant trade finance for small businesses and savings groups. Starting in Kenya.</p>
      </div>
      <div>
        <h4>Products</h4>
        <a href="how-it-works.html#duka">Duka Stock (Murabaha)</a>
        <a href="how-it-works.html#savings">Chamas</a>
        <a href="how-it-works.html#qard">Qard Hasan</a>
        <a href="zakat.html">Zakat calculator</a>
      </div>
      <div>
        <h4>Trust</h4>
        <a href="shariah.html">Shariah governance</a>
        <a href="fees.html">Fees and pricing</a>
        <a href="privacy.html">Privacy notice</a>
        <a href="faq.html">Questions</a>
      </div>
      <div>
        <h4>Company</h4>
        <a href="about.html">About Pesara</a>
        <a href="contact.html">Partner with us</a>
        <a href="contact.html">Contact</a>
        <a href="{app}">Open the app</a>
        <button class="theme-btn" type="button">Look: Auto</button>
      </div>
    </div>
    <p class="disclosure">Pesara Limited is a private company incorporated in Kenya. Products are offered subject to eligibility and approval.
    Fees and terms shown are proposed and will be final once approved by our Shariah Supervisory Board.
    Pesara does not charge interest or late-payment penalties. Examples are for illustration.</p>
    <div class="base">
      <span>© <span class="yr"></span> Pesara Limited · Nairobi, Kenya</span>
      <span><a href="privacy.html">Privacy</a></span>
    </div>
  </div>
</footer>
<script src="/site.js"></script>
</body>
</html>
"""

GET_APP = """
<section class="cta-band">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Get started</div>
      <h2>Open Pesara on your phone</h2>
      <p class="muted">Pesara runs in your phone's browser and installs like an app. No app store download needed. Membership is by invitation: a Pesara field officer registers you first, then you sign in with your phone number and a code we send by SMS.</p>
      <div class="actions"><a class="btn" href="{app}">Open app.pesara.ke</a><a class="btn ghost" href="contact.html">Talk to us</a></div>
    </div>
    <ol class="flow">
      <li>Open <b>app.pesara.ke</b> in Chrome or Safari.</li>
      <li>Tap <b>Add to Home screen</b> to install it.</li>
      <li>A Pesara field officer registers you, then you sign in with your phone number.</li>
      <li>Pay the one-off KSh 600 registration and you are a member.</li>
    </ol>
  </div>
</section>
""".replace("{app}", APP)

PAGES = {}

# ------------------------------------------------------------------ home
PAGES["index.html"] = ("Pesara | Shariah-compliant trade finance for small businesses",
"Pesara helps shopkeepers, traders and savings groups restock on fixed, interest-free terms. Murabaha trade finance and Qard Hasan, paid over M-Pesa. Starting in Kenya.",
"""
<div class="hero">
  <div class="wrap">
    <div>
      <div class="eyebrow">Islamic finance for everyday business</div>
      <h1>Stock for your shop. A fixed price. No interest.</h1>
      <p class="lead">Pesara buys the stock your business needs and sells it to you at a price fixed on day one. Pay weekly over M-Pesa. The price never grows, even if you pay late.</p>
      <div class="actions">
        <a class="btn" href="{app}">Open the app</a>
        <a class="btn ghost" href="how-it-works.html">See how it works</a>
      </div>
      <div class="trust">
        <span>Interest-free</span><span>Asset-backed</span><span>Price fixed upfront</span><span>No late penalties</span><span>Paid over M-Pesa</span>
      </div>
    </div>
    <div class="passbook" aria-label="Example: a Duka Stock plan in a Pesara Passbook">
      <div class="head"><b>Pesara Passbook</b><span>Mary W. · Duka Stock, 30 days</span></div>
      <div class="line"><span class="d">2 Dec</span><span>Stock paid to her supplier</span><b>KSh 20,000</b></div>
      <div class="line"><span class="d">2 Dec</span><span>Deposit and processing fee</span><b>KSh 4,500</b></div>
      <div class="line"><span class="d">9 Dec</span><span>First weekly payment</span><b>KSh 4,760</b></div>
      <div class="line"><span class="d">16 Dec</span><span>Second weekly payment</span><b>KSh 4,760</b></div>
      <div class="line"><span class="d">23 Dec</span><span>Paid late? No extra charge</span><b>KSh 0</b></div>
      <div class="total"><span>Her price, fixed on day one</span><b>KSh 19,040</b></div>
      <div class="stamp" aria-hidden="true"><span>PRICE<em>fixed</em>2 DEC 2026</span></div>
    </div>
  </div>
</div>

<div class="band">
  <div class="wrap stats">
    <div><b>7.6m</b><span>Kenyan adults save in informal groups<sup><a href="#src1">1</a></sup></span></div>
    <div><b>0%</b><span>interest on every Pesara product</span></div>
    <div><b>KSh 0</b><span>charged for paying late</span></div>
    <div><b>100%</b><span>of stock paid straight to the supplier</span></div>
  </div>
</div>

<section>
  <div class="wrap">
    <div class="eyebrow">Who Pesara is for</div>
    <h2>Built for the businesses that keep Africa trading</h2>
    <p class="muted" style="max-width:42em">Small shops, market stalls, motorbike taxis and savings groups move most of the money in East Africa, yet most of them cannot get fair, interest-free finance. Pesara starts with them.</p>
    <div class="grid4" style="margin-top:32px">
      <div class="card"><h3>Shop owners</h3><p class="muted">Neighbourhood shops (<i>dukas</i>) restocking flour, sugar, cooking oil and household goods.</p></div>
      <div class="card"><h3>Market traders</h3><p class="muted">Stall holders selling fresh produce, clothes and everyday goods in open markets.</p></div>
      <div class="card"><h3>Riders</h3><p class="muted">Motorbike taxi (<i>boda boda</i>) and tuk-tuk riders building a record of paying on time.</p></div>
      <div class="card"><h3>Savings groups</h3><p class="muted">Members of <i>chamas</i>, the community savings groups that millions of Kenyans already trust.</p></div>
    </div>
  </div>
</section>

<section class="dark">
  <div class="wrap">
    <div class="eyebrow">Products</div>
    <h2>Three products, each on a recognised Islamic contract</h2>
    <div class="grid3" style="margin-top:32px">
      <div class="card">
        <span class="tag">Murabaha</span>
        <h3>Duka Stock</h3>
        <ul>
          <li>Tell us the stock you need and who supplies it</li>
          <li>Pesara buys it, then sells it to you at a fixed price</li>
          <li>Pay weekly over 14 or 30 days</li>
        </ul>
        <a class="more" href="how-it-works.html#duka">How Duka Stock works</a>
      </div>
      <div class="card">
        <span class="tag">Chamas</span>
        <h3>Built around your chama</h3>
        <ul>
          <li>Your savings stay with your chama. Pesara never holds them</li>
          <li>Your treasurer confirms your savings and your chama stands behind you</li>
          <li>Pay on time and the stock you can order grows</li>
        </ul>
        <a class="more" href="how-it-works.html#savings">How it works with chamas</a>
      </div>
      <div class="card">
        <span class="tag">Qard Hasan</span>
        <h3>Interest-free help</h3>
        <ul>
          <li>For members who have saved for 3 months</li>
          <li>Pay back exactly what you received</li>
          <li>12 small weekly payments</li>
        </ul>
        <a class="more" href="how-it-works.html#qard">How Qard Hasan works</a>
      </div>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="eyebrow">Our principles</div>
    <h2>Fair by design, not by promise</h2>
    <div class="grid4" style="margin-top:32px">
      <div class="card"><h3>No riba</h3><p class="muted">We never charge interest. We earn a disclosed profit on real goods we buy and sell.</p></div>
      <div class="card"><h3>No gharar</h3><p class="muted">You see the full price, every fee and every payment before you agree. Nothing is hidden or uncertain.</p></div>
      <div class="card"><h3>Real assets</h3><p class="muted">Every Duka Stock deal is tied to goods delivered to a real business. We pay the supplier directly.</p></div>
      <div class="card"><h3>No penalties</h3><p class="muted">If you fall behind, we talk and agree a new plan. We never add charges for paying late.</p></div>
    </div>
    <div class="actions"><a class="btn ghost" href="shariah.html">Read our Shariah governance</a><a class="btn ghost" href="fees.html">See every fee</a></div>
  </div>
</section>

<section class="light">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Where your money goes</div>
      <h2>Payments go to Pesara's bank account. Never to a person.</h2>
      <p class="muted">Members pay over M-Pesa into Pesara Limited's account at KCB Bank. Field officers never collect money on their own numbers. Every payment is matched to its M-Pesa code and checked before it is recorded.</p>
      <p><strong>Pay to: M-Pesa Paybill 522522, Account 1358798931 (Pesara Limited, KCB).</strong></p>
    </div>
    <div class="card">
      <h3>Built to banking standards</h3>
      <ul>
        <li>Double-entry books: every shilling recorded once, on both sides</li>
        <li>A permanent history that cannot be edited or deleted</li>
        <li>Personal data encrypted and never sold</li>
        <li>Each member sees their own payments and balance in the app</li>
      </ul>
    </div>
  </div>
</section>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Free tool</div>
      <h2>Work out your Zakat in a minute</h2>
      <p class="muted">Our calculator counts cash, savings, shop stock and money owed to you, checks the nisab and shows what is due.</p>
      <a class="btn" href="zakat.html">Open the Zakat calculator</a>
    </div>
    <div class="card">
      <h3>Built by people who have run banks' systems</h3>
      <p class="muted">Pesara's founder has spent more than 15 years implementing core banking systems across over 50 financial institutions in East Africa.</p>
      <a class="more" href="about.html">About Pesara</a>
    </div>
  </div>
</section>
""".replace("{app}", APP) + GET_APP + """
<div class="wrap sources"><p id="src1">1. FinAccess Household Survey 2019 (Central Bank of Kenya, KNBS and FSD Kenya), as reported by <a href="https://cenfri.org/articles/savings-groups-exploring-the-collective-individualism-of-kenyan-womens-financial-lives/">Cenfri</a>.</p></div>
""")

# ------------------------------------------------------------------ how it works
PAGES["how-it-works.html"] = ("How Pesara works | Murabaha, chamas and Qard Hasan",
"How Pesara's Duka Stock (Murabaha), chamas and Qard Hasan work, step by step, with worked examples in Kenyan shillings.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">How it works</div>
    <h1>Simple products, explained in full</h1>
    <p class="lead">Each Pesara product uses a contract that Islamic finance has used for centuries. Here is how each one works, with real numbers.</p>
  </div>
</div>

<section id="join">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Becoming a member</div>
      <h2>Joining is by invitation, through a field officer</h2>
      <p class="muted">Pesara members join through a Pesara field officer, who meets you and registers you. If no officer has reached your area yet, leave your details on the contact page and we will get in touch.</p>
    </div>
    <ol class="flow">
      <li><b>Verify your phone.</b> We send a code by SMS, then you set a 4-digit PIN.</li>
      <li><b>Confirm who you are.</b> Add your ID details and a photo, and tell us about your business or work.</li>
      <li><b>Pay registration.</b> A one-off KSh 600 over M-Pesa. Add KSh 100 if you want a printed Passbook. Membership is then KSh 200 a month.</li>
      <li><b>Get your member number.</b> Once we check your details you can save, restock and join a group.</li>
    </ol>
  </div>
</section>

<section id="duka" class="light">
  <div class="wrap">
    <div class="eyebrow">Duka Stock · Murabaha</div>
    <h2>We buy your stock, then sell it to you at a fixed price</h2>
    <p class="muted" style="max-width:46em">Murabaha is a cost-plus sale. Pesara buys the goods from your supplier, so we own them first. We then sell them to you for the cost plus a markup we tell you upfront. The price is fixed the day you agree and never grows, even if you pay late.</p>
    <div class="grid2" style="margin-top:32px">
      <div>
        <ol class="flow">
          <li>In the app, list the stock you need and your supplier.</li>
          <li>We send an offer: the price, the deposit, the processing fee and every weekly payment.</li>
          <li>You accept and pay the 15% deposit and processing fee over M-Pesa.</li>
          <li>Pesara pays your supplier directly. The stock is ours, then yours.</li>
          <li>Your supplier delivers and you confirm in the app.</li>
          <li>You pay weekly: the first payment 7 days after Pesara pays your wholesaler, then every 7 days.</li>
        </ol>
        <p class="note small" style="margin-top:24px">You can get stock worth up to 5 times your chama savings, starting at KSh 5,000 and growing as you pay on time. Your chama stands behind you. No chama? We look at your business takings instead and you name a guarantor.</p>
      </div>
      <div class="card">
        <h3>Example: Mary's 30-day restock</h3>
        <div class="table-wrap"><table class="table">
          <tr><td>Stock from her supplier</td><td class="num">KSh 20,000</td></tr>
          <tr><td>Deposit (15%), paid upfront</td><td class="num">KSh 3,000</td></tr>
          <tr><td>Processing fee, paid upfront</td><td class="num">KSh 1,500</td></tr>
          <tr><td>Amount Pesara finances</td><td class="num">KSh 17,000</td></tr>
          <tr><td>Markup (12% for 30 days)</td><td class="num">KSh 2,040</td></tr>
          <tr class="total"><td>Mary pays after delivery</td><td class="num">KSh 19,040</td></tr>
          <tr><td>4 weekly payments, every 7 days</td><td class="num">KSh 4,760</td></tr>
        </table></div>
        <p class="muted small" style="margin-top:12px">Choose 14 days instead and the markup is 10%, paid in 2 weekly payments.</p>
      </div>
    </div>
  </div>
</section>

<section id="savings">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Chamas</div>
      <h2>Your savings stay with your chama</h2>
      <p class="muted">Pesara is a trade finance company. We do not take or hold savings. Keep saving with your chama, or with a licensed bank or SACCO. Your treasurer confirms how much you have saved, and that, with your record of paying on time, decides how much stock you can get.</p>
    </div>
    <div class="card">
      <ul>
        <li>Your chama keeps your savings, as it always has</li>
        <li>Your treasurer confirms your savings figure and gets an SMS each time it is recorded</li>
        <li>Your chama stands behind your Duka Stock</li>
        <li>Group Book for chamas that want a printed record</li>
        <li>Each order paid on time raises your next limit</li>
      </ul>
    </div>
  </div>
</section>

<section id="qard" class="light">
  <div class="wrap">
    <div class="eyebrow">Qard Hasan</div>
    <h2>Interest-free help for members who save</h2>
    <p class="muted" style="max-width:46em">Qard Hasan means a benevolent loan. You pay back exactly what you received, nothing more. It is for members who have saved for at least 3 months.</p>
    <div class="grid2" style="margin-top:32px">
      <div>
        <ol class="flow">
          <li>Show 3 months of saving with your chama, confirmed by the treasurer.</li>
          <li>Name two guarantors: your chama treasurer and a member of your household.</li>
          <li>Pay the flat processing fee upfront. It is the same for every amount.</li>
          <li>Receive the money and pay it back in 12 weekly payments.</li>
        </ol>
        <p class="note small" style="margin-top:24px">You can ask for up to 5 times your chama savings, as confirmed by your treasurer. KSh 4,000 saved qualifies for up to KSh 20,000.</p>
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

<section id="next">
  <div class="wrap">
    <div class="eyebrow">Coming next</div>
    <h2>Asset finance for riders</h2>
    <p class="muted" style="max-width:46em">We are designing a Murabaha plan for motorbikes and tuk-tuks, so riders can own the vehicle they work on. We will publish it here once our Shariah Supervisory Board has reviewed it.</p>
  </div>
</section>
""" + GET_APP)

# ------------------------------------------------------------------ shariah
PAGES["shariah.html"] = ("Shariah governance | Pesara",
"How Pesara designs its products to Shariah principles: the contracts we use, the AAOIFI standards they follow, what we never do, and the status of our Shariah governance.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Shariah governance</div>
    <h1>Halal by design, checked in the open</h1>
    <p class="lead">You should be able to check our work, not just take our word. This page sets out the contracts we use, the standards they follow and where our governance stands today.</p>
  </div>
</div>

<section>
  <div class="wrap">
    <div class="eyebrow">Our framework</div>
    <h2>Each product mapped to an international standard</h2>
    <p class="muted" style="max-width:46em">We design our products to follow the Shariah Standards of AAOIFI, the Accounting and Auditing Organization for Islamic Financial Institutions, which Islamic banks and regulators in many countries use as their reference.</p>
    <div class="table-wrap" style="margin-top:24px"><table class="table">
      <tr><th>Product</th><th>Contract</th><th>Reference standard</th><th>How we apply it</th></tr>
      <tr><td>Duka Stock</td><td>Murabaha (cost-plus sale)</td><td>AAOIFI Shariah Standard No. 8, Murabahah</td><td>Pesara buys and owns the goods before selling them. Cost and markup are disclosed and fixed at the sale.</td></tr>
      <tr><td>Qard Hasan</td><td>Qard (benevolent loan)</td><td>AAOIFI Shariah Standard No. 19, Loan (Qard)</td><td>Repaid at face value. One flat fee for the actual cost of service, the same for every amount.</td></tr>
      <tr><td>Guarantees</td><td>Kafalah (guarantee)</td><td>AAOIFI Shariah Standard No. 5, Guarantees</td><td>Chama and household guarantors, with no fee charged for guaranteeing.</td></tr>
      <tr><td>Zakat calculator</td><td>Zakat</td><td>AAOIFI Shariah Standard No. 35, Zakah</td><td>2.5% of zakatable wealth above the nisab, on a gold or silver basis you choose.</td></tr>
    </table></div>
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
          <li>Charge fees for actual work, paid upfront and never taken out of what you receive</li>
          <li>Record every shilling in double-entry books that cannot be edited</li>
        </ul>
      </div>
      <div class="card">
        <h3>We never</h3>
        <ul>
          <li>Charge interest (<i>riba</i>)</li>
          <li>Raise the price after you agree</li>
          <li>Add penalties when you pay late</li>
          <li>Sell goods we do not own</li>
          <li>Finance anything forbidden, such as alcohol, tobacco, pork or gambling</li>
          <li>Charge a Qard Hasan fee that grows with the amount</li>
        </ul>
      </div>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="eyebrow">Key terms</div>
    <h2>A short glossary</h2>
    <dl class="glossary">
      <div><dt>Riba</dt><dd>Interest, or any increase charged on money lent. Forbidden in Islamic finance.</dd></div>
      <div><dt>Gharar</dt><dd>Excessive uncertainty in a contract. We avoid it by fixing and disclosing every term upfront.</dd></div>
      <div><dt>Murabaha</dt><dd>A sale at cost plus a disclosed markup, often paid in instalments.</dd></div>
      <div><dt>Qard Hasan</dt><dd>A benevolent loan, repaid at exactly the amount received.</dd></div>
      <div><dt>Kafalah</dt><dd>A guarantee given by a third party for another person's obligation.</dd></div>
      <div><dt>Nisab</dt><dd>The minimum wealth, valued in gold or silver, above which Zakat is due.</dd></div>
    </dl>
  </div>
</section>

<section class="light">
  <div class="wrap">
    <div class="eyebrow">Where we stand</div>
    <h2>Our governance, honestly</h2>
    <p class="muted" style="max-width:46em">We publish each step as it is completed, so anyone can see how far our oversight has come.</p>
    <div class="table-wrap" style="margin-top:24px"><table class="table">
      <tr><th>Item</th><th>Status</th></tr>
      <tr><td>Independent Shariah Supervisory Board</td><td>Being appointed. Members' names and qualifications will be published here.</td></tr>
      <tr><td>Rulings (fatwa) on Duka Stock and Qard Hasan</td><td>To follow the board's appointment. Rulings will be published here in full.</td></tr>
      <tr><td>Annual Shariah review of how products actually run</td><td>Starts in the first year of operation. The report will be published here.</td></tr>
      <tr><td>Regulatory registrations</td><td>In progress.</td></tr>
      <tr><td>Registration with Kenya's Office of the Data Protection Commissioner</td><td>In progress.</td></tr>
    </table></div>
    <p class="note small" style="margin-top:24px">Our fees and terms are proposed until the board approves them. If the board asks for changes, we will make them and update this site.</p>
  </div>
</section>
""")

# ------------------------------------------------------------------ fees
PAGES["fees.html"] = ("Fees and pricing | Pesara",
"Every Pesara fee in one place: registration, monthly maintenance, Duka Stock markups and processing fees, and the Qard Hasan fee. No interest and no late penalties.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Fees and pricing</div>
    <h1>Every charge, in one place</h1>
    <p class="lead">There are no other fees. Whatever you pay appears in the app before you agree. All amounts are in Kenyan shillings (KSh).</p>
    <p class="note small">Proposed pricing, final once approved by our Shariah Supervisory Board.</p>
  </div>
</div>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Joining</div>
      <h2>Joining and membership</h2>
      <p class="muted">Registration is paid once when you join, over M-Pesa, and is not refundable. The Passbook is only for members who want one, and the Group Book only for chamas.</p>
      <p class="muted">Every member, including each member of a chama, pays KSh 200 a month from the month they join. It covers your account, records, SMS receipts and field officer visits. Unpaid months simply add up. We never add a penalty, and it is the same for every member whatever they owe. If it is still unpaid after the 5th of the month, a new Duka Stock order waits until it is cleared.</p>
    </div>
    <div class="card"><div class="table-wrap"><table class="table">
      <tr><td>Registration (every member, once)</td><td class="num">KSh 600</td></tr>
      <tr><td>Passbook (optional, once)</td><td class="num">KSh 100</td></tr>
      <tr><td>Group Book (chamas only, once)</td><td class="num">KSh 200</td></tr>
      <tr><td>Monthly maintenance (every member)</td><td class="num">KSh 200 / month</td></tr>
    </table></div></div>
  </div>
</section>

<section class="light">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Duka Stock</div>
      <h2>Markup and processing fee</h2>
      <p class="muted">The markup is our profit on the sale. It is fixed on day one and built into your weekly payments. The processing fee pays for the work: credit check, paperwork, a field visit and running your payments. It is paid upfront with your 15% deposit, before we pay your supplier, and is never taken out of your stock.</p>
      <div class="table-wrap" style="margin-top:24px"><table class="table">
        <tr><th>Plan</th><th class="num">Markup</th><th class="num">Payments</th></tr>
        <tr><td>14 days</td><td class="num">10%</td><td class="num">2 weekly</td></tr>
        <tr><td>30 days</td><td class="num">12%</td><td class="num">4 weekly</td></tr>
      </table></div>
      <p class="muted small" style="margin-top:12px">The markup is worked out on the amount we finance: the stock cost minus your deposit. Example: KSh 15,000 of stock on 30 days is a KSh 2,250 deposit and KSh 1,000 fee today, then 4 weekly payments of KSh 3,570.</p>
      <p class="muted small">Members with a clean record can order on the spot with a field officer (Duka Stock Express): up to 5 times their chama savings, KSh 5,000 on a first order, rising to KSh 50,000 as orders are paid off.</p>
    </div>
    <div class="card">
      <h3>Processing fee by amount financed</h3>
      <div class="table-wrap"><table class="table">
        <tr><th>Amount financed</th><th class="num">Fee</th></tr>
        <tr><td>Up to KSh 5,000</td><td class="num">KSh 500</td></tr>
        <tr><td>KSh 5,001 – 15,000</td><td class="num">KSh 1,000</td></tr>
        <tr><td>KSh 15,001 – 20,000</td><td class="num">KSh 1,500</td></tr>
        <tr><td>KSh 20,001 – 30,000</td><td class="num">KSh 2,000</td></tr>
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
        <li>Late-payment penalties</li>
        <li>Fees taken out of what you receive</li>
        <li>Charges for paying early</li>
        <li>Maintenance fees that rise with what you owe</li>
      </ul>
    </div>
  </div>
</section>
""")

# ------------------------------------------------------------------ zakat
PAGES["zakat.html"] = ("Zakat calculator | Pesara",
"Free Zakat calculator for households and small businesses. Counts cash, savings, shop stock and money owed to you, and checks the nisab on a gold or silver basis.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Free tool</div>
    <h1>Zakat calculator</h1>
    <p class="lead">Zakat is 2.5% of the wealth you have held for a full lunar year, once it reaches the nisab. Enter what you have today. Amounts are in Kenyan shillings, but the maths works in any currency.</p>
  </div>
</div>

<section class="light">
  <div class="wrap grid2">
    <form id="zakat" style="max-width:none">
      <label>Cash at home and on mobile money<input name="cash" inputmode="numeric" placeholder="0"></label>
      <label>Bank, SACCO and savings group balances<input name="savings" inputmode="numeric" placeholder="0"></label>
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
      <label>Today's price per gram<input name="price" inputmode="decimal" placeholder="Check today's price"></label>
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

# ------------------------------------------------------------------ faq
FAQ = [
    ("Is Pesara halal?", "We design every product to Shariah principles and map each one to an AAOIFI Shariah Standard. Duka Stock is a Murabaha sale of real goods, and Qard Hasan is repaid at face value. Our independent Shariah Supervisory Board is being appointed, and its rulings will be published. See <a href=\"shariah.html\">Shariah governance</a>."),
    ("Is Pesara only for Muslims?", "No. Pesara is open to everyone. Many members simply want fair, fixed prices with no interest and no penalties."),
    ("How is the Duka Stock markup different from interest?", "Interest is charged on money over time and grows when you pay late. Our markup is profit on a sale: we buy the goods first, then sell them to you at a price fixed on day one. It never changes, whatever happens later."),
    ("What happens if I pay late?", "We do not add any charge. We will call you, find out what happened and agree a new payment plan. Your guarantor may also help."),
    ("What is the monthly maintenance fee?", "KSh 200 a month from every member, including each chama member, from the month you join. It pays for your account, records, SMS receipts and field officer visits. It is the same for everyone and never grows with what you owe. If you miss a month it simply adds up, with no penalty."),
    ("Why do I pay a processing fee?", "It covers the real work: a credit check, paperwork, a field visit and running your payments. It is paid upfront and never taken out of your stock or money."),
    ("Where do I send money?", "Only to Pesara Limited's account at KCB Bank, over M-Pesa. The app shows the exact steps. Never send Pesara money to a person's own phone number."),
    ("Does Pesara keep my savings?", "No. Pesara is a trade finance company and does not take or hold savings. Keep your savings with your chama or a licensed bank or SACCO. If you saved with Pesara before, we are returning it to your M-Pesa."),
    ("How much stock can I get?", "Up to 5 times your chama savings, as confirmed by your treasurer. Riders and traders without a chama can qualify on their business takings, with a guarantor, for up to half of one month's takings. Your first order can be up to KSh 5,000, then KSh 15,000, KSh 30,000 and KSh 50,000 as you pay orders off on time."),
    ("Who can be a guarantor?", "For Duka Stock, your chama or another guarantor we agree with you. For Qard Hasan, your chama treasurer and a member of your household."),
    ("When are payments due?", "Every 7 days from the day Pesara pays your wholesaler, over M-Pesa. The app reminds you by SMS the day before and on the day."),
    ("Who do you pay for my stock?", "We pay your supplier directly. The money never passes through your hands, and your supplier knows the stock is coming."),
    ("Is my data safe?", "We collect only what we need, store it encrypted and never sell it. Read our <a href=\"privacy.html\">privacy notice</a>."),
    ("Where does Pesara operate?", "We are starting in Kenya. If you would like Pesara in your country, <a href=\"contact.html\">tell us</a>."),
]

PAGES["faq.html"] = ("Questions about Pesara",
"Answers to common questions about Pesara: Shariah compliance, Duka Stock markup, late payments, fees, chamas, guarantors and data.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Questions</div>
    <h1>Questions people ask us</h1>
  </div>
</div>
<section>
  <div class="wrap narrow">
""" + "".join(f"    <details><summary>{q}</summary><p>{a}</p></details>\n" for q, a in FAQ) + """  </div>
</section>
""" + GET_APP)

# ------------------------------------------------------------------ about
PAGES["about.html"] = ("About Pesara",
"Pesara Limited is a Kenyan company building Shariah-compliant trade finance for small businesses and savings groups. Founded by Sidney Essendi.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">About Pesara</div>
    <h1>Fair finance for the people who keep Africa trading</h1>
    <p class="lead">Shops, market stalls and savings groups move a large share of East Africa's money on trust and handwritten books. Pesara gives them fixed, interest-free terms, clear records and payments over mobile money.</p>
  </div>
</div>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Why we exist</div>
      <h2>Most small businesses only get offered interest</h2>
      <p class="muted">Mobile loans in East Africa are fast but costly, and late fees can quickly add to what people owe. Many people avoid interest for reasons of faith, and many more simply want a price they can plan around.</p>
      <p class="muted">Pesara uses the oldest tools of Islamic trade, the cost-plus sale and the benevolent loan, and delivers them over M-Pesa, the mobile money service most Kenyans already use every day.</p>
    </div>
    <div class="card">
      <h3>Our approach</h3>
      <ul>
        <li>Finance real goods, not cash</li>
        <li>Fix every price before the member agrees</li>
        <li>Pay suppliers directly</li>
        <li>Meet members where they are, with field officers in their area</li>
        <li>Publish our fees and our Shariah governance in full</li>
      </ul>
    </div>
  </div>
</section>

<section class="light">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">The company</div>
      <h2>Pesara Limited</h2>
      <p class="muted">A private company incorporated in Kenya and based in Nairobi. We are starting in Kenya, with the rest of East Africa next.</p>
      <p class="muted">Our books are kept to banking standards: double entry, every shilling recorded once, and a permanent history that cannot be edited.</p>
    </div>
    <div class="card">
      <h3>Sidney Essendi</h3>
      <p class="eyebrow" style="margin-bottom:10px">Founder</p>
      <p class="muted">More than 15 years implementing core banking systems across over 50 financial institutions in East Africa. Former Head of ICT at Faulu Microfinance Bank.</p>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="eyebrow">Work with us</div>
    <h2>Suppliers, groups, investors and scholars</h2>
    <p class="muted" style="max-width:46em">We are building Pesara with wholesalers who supply our members, savings groups who want clean records, impact investors who back Shariah-compliant finance, and scholars who can strengthen our governance.</p>
    <a class="btn" href="contact.html">Partner with Pesara</a>
  </div>
</section>
""")

# ------------------------------------------------------------------ contact
PAGES["contact.html"] = ("Contact and partnerships | Pesara",
"Get in touch with Pesara: wholesalers and suppliers, savings groups, impact investors, Shariah scholars and press.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Contact</div>
    <h1>Partner with Pesara</h1>
    <p class="lead">Tell us who you are and what you have in mind. We read every message and reply by email.</p>
  </div>
</div>

<section class="light">
  <div class="wrap grid2">
    <form id="enquiry" novalidate>
      <label>Your name<input name="fullname" required maxlength="80" autocomplete="name"></label>
      <label>Organisation<input name="organisation" maxlength="120" autocomplete="organization"></label>
      <label>Email<input name="email" type="email" required maxlength="160" autocomplete="email"></label>
      <label>Phone (optional, with country code)<input name="phone" maxlength="30" inputmode="tel" autocomplete="tel" placeholder="+254 712 345 678"></label>
      <label>Country<input name="country" maxlength="60" autocomplete="country-name"></label>
      <label>I am a
        <select name="kind">
          <option value="supplier">Wholesaler or supplier</option>
          <option value="group">Savings group, SACCO or cooperative</option>
          <option value="investor">Investor or funder</option>
          <option value="scholar">Shariah scholar or advisor</option>
          <option value="press">Journalist</option>
          <option value="other">Something else</option>
        </select>
      </label>
      <label>Message<textarea name="message" required maxlength="2000" rows="5"></textarea></label>
      <button class="btn" type="submit">Send message</button>
      <div class="msg" role="status"></div>
    </form>
    <div class="stack">
      <div class="card">
        <h3>Wholesalers and suppliers</h3>
        <p class="muted">Get paid in full, upfront, by Pesara when our members restock from you.</p>
      </div>
      <div class="card">
        <h3>Savings groups and SACCOs</h3>
        <p class="muted">Give your members clean records and access to interest-free stock.</p>
      </div>
      <div class="card">
        <h3>Investors and funders</h3>
        <p class="muted">Back asset-backed, Shariah-compliant finance for small businesses in East Africa.</p>
      </div>
      <div class="card">
        <h3>Members</h3>
        <p class="muted">For help with your account, open the app or speak to your field officer.</p>
      </div>
    </div>
  </div>
</section>
""")

# ------------------------------------------------------------------ privacy
PAGES["privacy.html"] = ("Privacy notice | Pesara",
"How Pesara Limited collects, uses and protects personal data under Kenya's Data Protection Act, 2019.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Privacy notice</div>
    <h1>How we handle your data</h1>
    <p class="lead">Pesara Limited is responsible for the personal data described here. We follow Kenya's Data Protection Act, 2019.</p>
  </div>
</div>
<section>
  <div class="wrap narrow prose">
    <h2>What we collect</h2>
    <ul>
      <li>Your name, phone number and, if you choose, a PIN or fingerprint unlock on your own device</li>
      <li>Your national ID details and a photo, to confirm who you are</li>
      <li>Details of your business or work, such as your shop, stall, vehicle or chama</li>
      <li>Your payments, the chama savings figure your treasurer confirms, and M-Pesa transaction codes</li>
      <li>For partners: the details you send us through our contact form</li>
    </ul>
    <h2>Why we use it</h2>
    <ul>
      <li>To open and run your membership and the products you choose</li>
      <li>To check eligibility, including a credit reference check when you apply for stock</li>
      <li>To record payments accurately and prevent fraud</li>
      <li>To send you codes, reminders and receipts by SMS</li>
      <li>To meet our legal and regulatory duties</li>
    </ul>
    <h2>Who we share it with</h2>
    <p>Only the service providers who help us run Pesara, such as our cloud hosting, SMS and payment providers, credit reference bureaus when we check eligibility, and authorities where the law requires it. Your guarantor sees only what they need to support your plan. We never sell your data.</p>
    <h2>How we protect it</h2>
    <p>Data is encrypted in transit and at rest. Staff and field officers can only see the members they work with. Financial records are kept in a permanent history that cannot be edited.</p>
    <h2>How long we keep it</h2>
    <p>For as long as you are a member, then for as long as the law requires us to keep financial records.</p>
    <h2>Your rights</h2>
    <p>You can ask to see the data we hold about you, correct it, object to some uses, or ask us to delete it where the law allows. You can also complain to Kenya's Office of the Data Protection Commissioner.</p>
    <h2>Contact</h2>
    <p>To make a request, use our <a href="contact.html">contact form</a> and choose "Something else", or speak to your field officer.</p>
  </div>
</section>
""")


def nav_html(current: str) -> str:
    return "".join(
        f'<a href="{href}"{" aria-current=\"page\"" if href == current else ""}>{label}</a>'
        for href, label in NAV
    )


ORG_LD = """<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Pesara Limited","url":"https://pesara.ke","logo":"https://pesara.ke/logo.svg","address":{"@type":"PostalAddress","addressLocality":"Nairobi","addressCountry":"KE"},"description":"Shariah-compliant trade finance and savings for small businesses and savings groups."}</script>
"""

FAQ_LD = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[' + ",".join(
    '{"@type":"Question","name":%s,"acceptedAnswer":{"@type":"Answer","text":%s}}' % (
        __import__("json").dumps(q), __import__("json").dumps(__import__("re").sub("<[^>]+>", "", a)))
    for q, a in FAQ) + "]}</script>\n"

import site_sw as SW  # noqa: E402

def slug(name: str) -> str:
    return "" if name == "index.html" else name.removesuffix(".html")


def render(lang: str, name: str, title: str, desc: str, body: str, extra: str) -> str:
    sw = lang == "sw"
    has_sw = name in SW.PAGES
    url = f"{SITE}/sw/{slug(name)}" if sw else f"{SITE}/{slug(name)}"
    alternates = (f'<link rel="alternate" hreflang="en" href="{SITE}/{slug(name)}">\n'
                  f'<link rel="alternate" hreflang="sw" href="{SITE}/sw/{slug(name)}">\n') if has_sw else ""
    if sw:
        nav = "".join(
            f'<a href="{"/sw/" + slug(h) if h in SW.PAGES else "/" + slug(h)}"{" aria-current=\"page\"" if h == name else ""}>{SW.NAV[h]}</a>'
            for h, _ in NAV)
        switch_url, switch_lang, switch = f"/{slug(name)}", "en", "English"
    else:
        nav = nav_html(name)
        switch_url = f"/sw/{slug(name)}" if has_sw else "/sw/"
        switch_lang, switch = "sw", "Kiswahili"
    head = HEAD.format(title=title, desc=desc, url=url, nav=nav, app=APP, extra=extra, lang=lang, alternates=alternates,
                       skip=SW.UI["Skip to content"] if sw else "Skip to content", menu=SW.UI["Menu"] if sw else "Menu",
                       open_app=SW.UI["Open the app"] if sw else "Open the app", home="/sw/" if sw else "/",
                       switch_url=switch_url, switch_lang=switch_lang, switch=switch)
    return head + body + (SW.FOOT if sw else FOOT.replace("{app}", APP))


for name, (title, desc, body) in PAGES.items():
    extra = ORG_LD if name == "index.html" else FAQ_LD if name == "faq.html" else ""
    (OUT / name).write_text(render("en", name, title, desc, body, extra), encoding="utf-8")

(OUT / "sw").mkdir(exist_ok=True)
for name, (title, desc, body) in SW.PAGES.items():
    (OUT / "sw" / name).write_text(render("sw", name, title, desc, body, ""), encoding="utf-8")

urls = "".join(
    f"<url><loc>{SITE}/{'' if n == 'index.html' else n.removesuffix('.html')}</loc></url>" for n in PAGES
) + "".join(f"<url><loc>{SITE}/sw/{slug(n)}</loc></url>" for n in SW.PAGES)
(OUT / "sitemap.xml").write_text(
    f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n',
    encoding="utf-8",
)
print("built", ", ".join(PAGES))
