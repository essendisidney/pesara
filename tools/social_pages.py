"""Turn posted social posts into pages on pesara.ke, so each one keeps working for us on Google.

Usage: python3 tools/social_pages.py
Reads docs/social/queue/*.md with status: posted and writes:
  web/tips/<date>.html and web/sw/tips/<date>.html   (one page per post, English and Kiswahili)
  web/tips/index.html and web/sw/tips/index.html     (newest first)
and keeps the /tips entries in web/sitemap.xml current. Safe to run any number of times.
The page shell (head, menu, footer) is copied from web/learn.html and web/sw/learn.html.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
QUEUE = ROOT / "docs" / "social" / "queue"
SITE = "https://pesara.ke"
MONTHS_SW = ["Januari", "Februari", "Machi", "Aprili", "Mei", "Juni", "Julai", "Agosti", "Septemba", "Oktoba", "Novemba", "Desemba"]
MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
CTA = re.compile(r"^(Joining is by invitation|Kujiunga ni kwa mwaliko).*$", re.M)


def read(post: Path) -> dict | None:
    text = post.read_text(encoding="utf-8")
    parts = text.split("---")
    if len(parts) < 3:
        return None
    meta = dict(re.findall(r"^(\w+):\s*(.*?)\s*(?:#.*)?$", parts[1], re.M))
    if meta.get("status") != "posted":
        return None
    body = "---".join(parts[2:])
    en = re.search(r"## English\s*(.*?)(?=## Kiswahili|\Z)", body, re.S)
    sw = re.search(r"## Kiswahili\s*(.*)", body, re.S)
    return {**meta, "en": (en.group(1) if en else "").strip(), "sw": (sw.group(1) if sw else "").strip()}


def paras(text: str) -> str:
    text = CTA.sub("", text).strip()
    return "\n".join(f"    <p>{html.escape(p.strip())}</p>" for p in re.split(r"\n\s*\n", text) if p.strip())


def nice_date(iso: str, sw: bool) -> str:
    y, m, d = (int(x) for x in iso.split("-"))
    return f"{d} {(MONTHS_SW if sw else MONTHS_EN)[m - 1]} {y}"


def shell(sw: bool) -> tuple[str, str]:
    src = (WEB / "sw" / "learn.html" if sw else WEB / "learn.html").read_text(encoding="utf-8")
    src = re.sub(r'<script type="application/ld\+json">.*?</script>\n', "", src, flags=re.S)
    # Pages live one folder down, so make every relative link absolute.
    src = re.sub(r'href="index\.html(#[^"]*)?"', lambda m: f'href="/{m.group(1) or ""}"', src)
    src = re.sub(r'href="([a-z-]+)\.html(#[^"]*)?"', lambda m: f'href="/{m.group(1)}{m.group(2) or ""}"', src)
    a = src.index('<main id="main">')
    b = src.index("</main>") + len("</main>")
    return src[:a], src[b:]


def page(sw: bool, title: str, desc: str, path: str, alt_path: str, main: str, ld: dict | None) -> str:
    head, foot = shell(sw)
    head = re.sub(r"<title>.*?</title>", f"<title>{html.escape(title)} | Pesara</title>", head)
    for key in ('name="description" content="', 'property="og:description" content="'):
        head = re.sub(re.escape(key) + r'[^"]*', key + html.escape(desc, quote=True), head)
    head = re.sub(r'(property="og:title" content=")[^"]*', r"\g<1>" + html.escape(title, quote=True) + " | Pesara", head)
    en_path, sw_path = (alt_path, path) if sw else (path, alt_path)
    head = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{SITE}{path}">', head)
    head = re.sub(r'(property="og:url" content=")[^"]*', r"\g<1>" + SITE + path, head)
    head = re.sub(r'<link rel="alternate" hreflang="en" href="[^"]*">', f'<link rel="alternate" hreflang="en" href="{SITE}{en_path}">', head)
    head = re.sub(r'<link rel="alternate" hreflang="sw" href="[^"]*">', f'<link rel="alternate" hreflang="sw" href="{SITE}{sw_path}">', head)
    head = re.sub(r'<a class="lang" href="[^"]*"', f'<a class="lang" href="{alt_path}"', head)
    head = head.replace(' aria-current="page"', "")
    if ld:
        head = head.replace("</head>", f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n</head>', 1)
    return head + main + foot


def heads(p: dict, sw: bool) -> tuple[str, str]:
    """Headline and subline in the page's language. Kiswahili uses card_headline_sw / card_sub_sw
    when the post has them, else the first two lines of the Kiswahili text."""
    if not sw:
        return p.get("card_headline", ""), p.get("card_sub", "")
    lines = [l.strip() for l in re.split(r"(?<=[.!?])\s+|\n+", CTA.sub("", p["sw"])) if l.strip()]
    return (p.get("card_headline_sw") or (lines[0] if lines else p.get("card_headline", "")),
            p.get("card_sub_sw") or (lines[1] if len(lines) > 1 else ""))


def link_for(p: dict, sw: bool) -> str:
    more = p.get("link", "")
    m = re.match(r"https://pesara\.ke/(?:sw/)?([a-z-]*?)(?:\.html)?(#.*)?$", more)
    if m:
        return ("/sw/" if sw else "/") + m.group(1) + (m.group(2) or "")
    return more


def post_main(p: dict, sw: bool) -> str:
    back = "/sw/tips" if sw else "/tips"
    label = "Ushauri wa biashara" if sw else "Business tips"
    card = f'\n    <img class="photo" src="/social/{p["date"]}.jpg" width="1080" height="1080" alt="{html.escape(p.get("card_headline", ""), quote=True)}" loading="lazy" decoding="async">' if (WEB / "social" / f'{p["date"]}.jpg').exists() else ""
    more = link_for(p, sw)
    head, sub = heads(p, sw)
    more_html = f'\n    <p><a class="more" href="{html.escape(more, quote=True)}">{"Soma zaidi" if sw else "Read more"}</a></p>' if more else ""
    return f'''<main id="main">

<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow"><a href="{back}">{label}</a> · {html.escape(p.get("theme", ""))}</div>
    <h1>{html.escape(head)}</h1>
    <p class="lead">{html.escape(sub)}</p>
    <p class="note small">{nice_date(p["date"], sw)}</p>
  </div>
</div>

<section>
  <div class="wrap narrow tip">
{paras(p["sw"] if sw else p["en"])}{more_html}{card}
    <p class="small muted" style="margin-top:32px">{"Kujiunga ni kwa mwaliko kupitia afisa wa Pesara. WhatsApp 0757 241 992." if sw else "Joining is by invitation through a Pesara field officer. WhatsApp 0757 241 992."}</p>
  </div>
</section>
</main>'''


def index_main(posts: list[dict], sw: bool) -> str:
    base = "/sw/tips" if sw else "/tips"
    items = "\n".join(
        f'      <a class="tip-item" href="{base}/{p["date"]}"><span class="small muted">{nice_date(p["date"], sw)} · {html.escape(p.get("theme", ""))}</span>'
        f'<b>{html.escape(heads(p, sw)[0])}</b><span class="muted">{html.escape(heads(p, sw)[1])}</span></a>'
        for p in posts)
    empty = f'      <p class="muted">{"Ushauri wa kwanza unakuja wiki hii." if sw else "The first tips arrive this week."}</p>'
    return f'''<main id="main">

<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">{"Ushauri" if sw else "Tips"}</div>
    <h1>{"Ushauri wa biashara" if sw else "Business tips"}</h1>
    <p class="lead">{"Mawazo mafupi kuhusu stock, kumbukumbu, chama na biashara ya haki. Mapya kila siku ya kazi." if sw else "Short, useful ideas on stock, records, chamas and fair trade. New every working day."}</p>
  </div>
</div>

<section>
  <div class="wrap narrow tips">
{items or empty}
  </div>
</section>
</main>'''


def main() -> None:
    posts = [p for p in (read(f) for f in sorted(QUEUE.glob("*.md"))) if p]
    posts.sort(key=lambda p: p["date"], reverse=True)
    for sw in (False, True):
        out = WEB / ("sw/tips" if sw else "tips")
        out.mkdir(parents=True, exist_ok=True)
        for p in posts:
            path = f'/{"sw/" if sw else ""}tips/{p["date"]}'
            alt = f'/{"" if sw else "sw/"}tips/{p["date"]}'
            head, sub = heads(p, sw)
            ld = {"@context": "https://schema.org", "@type": "Article", "headline": head, "datePublished": p["date"],
                  "inLanguage": "sw" if sw else "en", "publisher": {"@type": "Organization", "name": "Pesara Limited", "url": SITE}}
            if (WEB / "social" / f'{p["date"]}.jpg').exists():
                ld["image"] = f'{SITE}/social/{p["date"]}.jpg'
            (out / f'{p["date"]}.html').write_text(page(sw, head or "Pesara", sub or head, path, alt, post_main(p, sw), ld), encoding="utf-8")
        title = "Ushauri wa biashara" if sw else "Business tips"
        desc = ("Ushauri mfupi wa biashara kutoka Pesara: stock, kumbukumbu, chama na biashara ya haki." if sw
                else "Short business tips from Pesara: stock, records, chamas and fair, interest-free trade.")
        (out / "index.html").write_text(page(sw, title, desc, "/sw/tips" if sw else "/tips", "/tips" if sw else "/sw/tips", index_main(posts, sw), None), encoding="utf-8")

    # Sitemap: replace every /tips entry with the current list.
    sm_path = WEB / "sitemap.xml"
    sm = re.sub(r"<url><loc>https://pesara\.ke/(sw/)?tips[^<]*</loc>.*?</url>", "", sm_path.read_text(encoding="utf-8"), flags=re.S)
    entries = []
    for slug in ["tips"] + [f'tips/{p["date"]}' for p in posts]:
        alt = (f'<xhtml:link rel="alternate" hreflang="en" href="{SITE}/{slug}"/>'
               f'<xhtml:link rel="alternate" hreflang="sw" href="{SITE}/sw/{slug}"/>')
        entries.append(f"<url><loc>{SITE}/{slug}</loc>{alt}</url><url><loc>{SITE}/sw/{slug}</loc>{alt}</url>")
    sm_path.write_text(sm.replace("</urlset>", "".join(entries) + "</urlset>"), encoding="utf-8")
    print(f"{len(posts)} posted tip(s) published as pages")


if __name__ == "__main__":
    main()
