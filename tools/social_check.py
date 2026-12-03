"""Check Pesara social posts before they are queued or posted.

Usage: python3 tools/social_check.py docs/social/queue/2026-12-04.md [...]
Exits 1 if any post breaks a rule in docs/social/PLAYBOOK.md.
"""
import re
import sys
from pathlib import Path

FIELDS = ["date", "theme", "status", "card_headline", "card_sub", "link"]
STATUSES = {"queued", "posted", "held"}
CTA_EN = "Joining is by invitation through a Pesara field officer. WhatsApp 0757 241 992 · pesara.ke"
CTA_SW = "Kujiunga ni kwa mwaliko kupitia afisa wa Pesara. WhatsApp 0757 241 992 · pesara.ke"

# Words that break the hard rules (lending, savings, returns, hype, promises).
BANNED = [
    r"\bloans?\b", r"\blend(ing|er|ers)?\b", r"\bmkopo\b", r"\bmikopo\b", r"\bkukopa\b",
    r"\bcash\b", r"\bdisburs", r"\binstant money\b", r"\bget money\b",
    r"\bdeposit (your )?savings\b", r"\bsave with (us|pesara)\b", r"\bweka akiba (na|kwa) pesara\b",
    r"\breturns?\b", r"\binvest (with|in) pesara\b", r"\bwekeza\b", r"\binterest earned\b",
    r"\bguarantee(d)? approval\b", r"\bapproved in\b", r"\bin minutes\b", r"\bdakika\b",
    r"\bgame.?changer\b", r"\brevolution", r"\bunlock\b",
    r"\bfuliza\b", r"\btala\b", r"\bbranch app\b", r"\bziya\b", r"\bm-?shwari\b", r"\bkcb m-?pesa\b",
]
ALLOWED_PHRASES = ["deposit and processing fee", "15% deposit"]  # the murabaha deposit is fine


def check(path: Path) -> list[str]:
    errs = []
    text = path.read_text(encoding="utf-8")
    m = re.match(r"---\n(.*?)\n---\n(.*)", text, re.S)
    if not m:
        return [f"{path}: no frontmatter"]
    meta = dict(re.findall(r"^(\w+):\s*(.*?)\s*(?:#.*)?$", m.group(1), re.M))
    body = m.group(2)
    for f in FIELDS:
        if not meta.get(f):
            errs.append(f"{path}: missing {f}")
    if meta.get("status") not in STATUSES:
        errs.append(f"{path}: status must be one of {sorted(STATUSES)}")
    if meta.get("date") and meta["date"] != path.stem:
        errs.append(f"{path}: date {meta['date']} does not match file name")
    if not meta.get("link", "").startswith("https://pesara.ke"):
        errs.append(f"{path}: link must be on https://pesara.ke")
    if len(meta.get("card_headline", "")) > 48:
        errs.append(f"{path}: card_headline over 48 characters")
    if len(meta.get("card_sub", "")) > 60:
        errs.append(f"{path}: card_sub over 60 characters")

    parts = re.split(r"^## (English|Kiswahili)\s*$", body, flags=re.M)
    sections = {parts[i]: parts[i + 1].strip() for i in range(1, len(parts) - 1, 2)}
    for lang, cta in (("English", CTA_EN), ("Kiswahili", CTA_SW)):
        s = sections.get(lang, "")
        if not s:
            errs.append(f"{path}: no {lang} section")
            continue
        if cta not in s:
            errs.append(f"{path}: {lang} section must end with the call to action")
        if len(s) > 1100:
            errs.append(f"{path}: {lang} section over 1,100 characters")
        if s.count("#") > 4:
            errs.append(f"{path}: {lang} has more than 4 hashtags")

    low = body.lower()
    for ok in ALLOWED_PHRASES:
        low = low.replace(ok, "")
    for pat in BANNED:
        hit = re.search(pat, low)
        if hit:
            errs.append(f"{path}: banned wording '{hit.group(0)}' (see PLAYBOOK hard rules)")
    if re.search(r"\b(07|01|2547)\d{8}\b", body.replace(" ", "")) and "0757241992" not in body.replace(" ", ""):
        errs.append(f"{path}: a phone number other than the help line")
    return errs


def main() -> int:
    files = [Path(a) for a in sys.argv[1:]]
    if not files:
        print("usage: social_check.py FILE...")
        return 2
    errs = [e for f in files for e in check(f)]
    for e in errs:
        print("FAIL", e)
    print(f"{len(files)} post(s) checked, {len(errs)} problem(s)")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
