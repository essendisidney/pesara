# Pesara social media, run by agents

Owner: Sidney Essendi. Started 3 Dec 2026.
Two scheduled agents do the work. This file is their rulebook. Change this file to change what they do.

## The two agents

| Agent | When (Nairobi) | What it does |
| --- | --- | --- |
| **Writer** | Fridays 14:41 | Writes next week's posts (Mon–Sat) into `docs/social/queue/`, makes the image cards, runs the check, pushes, deploys the website so the cards are live. |
| **Publisher** | Mon–Sat 12:53 | Posts today's queued post to every connected channel, logs it in `docs/social/log/`, marks it posted. |

Nothing posts twice: the Publisher only posts a file with `status: queued`, and marks it `posted` before it finishes.

## Channels

| Channel | How | Status |
| --- | --- | --- |
| Facebook Page "Pesara" (id 1414798461725317) | Zapier `FacebookV2CLIAPI`, `facebook_pages_create_page_post` (Activepieces needs a paid plan for this) | Connected 3 Dec 2026 |
| Instagram @pesara.ke | Zapier `InstagramBusinessCLIAPI`, `publish_media_v2` (needs a live card image). Caption is the Kiswahili section only (Sidney, 4 Dec 2026); the card carries the English headline | Connected 4 Dec 2026 |
| WhatsApp Channel / Status | No posting API. The Publisher sends Sidney the Kiswahili text and card link to paste | Manual |
| LinkedIn (Pesara page) | Only once a Pesara LinkedIn page exists and is connected. Never the AfronomicsFeed page or Sidney's profile | Not set up |

If a channel is not connected, the Publisher skips it. Every day it also sends Sidney the Kiswahili text to paste into WhatsApp.

## Who we talk to

Duka owners, market traders, boda and tuk-tuk riders, chama members. Mostly Kenyan, many Muslim, many on the coast. Busy people on cheap phones.

## Voice (agents may change this)

- Plain, short lines. Talk like a field officer, not a bank.
- Every post in **English and Kiswahili**. Kiswahili is the main one for WhatsApp and the only caption on Instagram (one language per Instagram post, never both).
- One idea per post. Real numbers from `web/fees.html` and `web/how-it-works.html` only.
- No hype, no emojis walls (two at most), no "revolutionary", "game-changer", "unlock".
- End with the one call to action below.

## Call to action (always the same)

EN: `Joining is by invitation through a Pesara field officer. WhatsApp 0757 241 992 · pesara.ke`
SW: `Kujiunga ni kwa mwaliko kupitia afisa wa Pesara. WhatsApp 0757 241 992 · pesara.ke`

## Hard rules (LOCKED: agents may add or tighten, never remove or loosen. The check script enforces the word list)

1. Pesara finances **goods** (stock, assets). Never say loan, cash, mkopo, "get money", "instant money", disbursement. Qard Hasan is "interest-free support", not a loan offer.
2. Never talk about Pesara **holding savings**, deposits, returns, interest earned, or investing with Pesara. Savings stay with the chama.
3. Never promise approval or speed ("approved in minutes", "guaranteed").
4. Prices only as on the website, and say they are proposed until our Shariah Supervisory Board approves them.
5. Never name or attack another lender, app or company.
6. No real member names, faces or phone numbers. Examples are marked as examples.
7. Respectful on faith. No fatwa claims. We "follow AAOIFI standards"; we do not claim certificates we don't have.
8. No posts about Pesara's staff, money, investors or internal matters.

## Weekly rhythm (agents may change this)

| Day | Theme |
| --- | --- |
| Mon | How it works: one step of Duka Stock, Asset Finance or Qard Hasan |
| Tue | Duka tip: stock, cash flow, records (useful even to non-members) |
| Wed | Fees in the open: one fee or one "we never charge" |
| Thu | Chama corner: running a group, records, guarantees |
| Fri | Jumu'ah: one Islamic trade principle (riba, murabaha, zakat, honest weights) |
| Sat | Questions: one FAQ answered from `web/faq.html` |
| Sun | Rest |

No topic repeats within 21 days (the Writer checks the log).

## Post file format

`docs/social/queue/YYYY-MM-DD.md`

```
---
date: 2026-12-04
theme: Jumu'ah
status: queued        # queued | posted | held
card_headline: Trade came before banking
card_sub: A fixed price. No interest.
link: https://pesara.ke/how-it-works.html
---
## English
...
## Kiswahili
...
```

Card image: `web/social/YYYY-MM-DD.jpg`, live at `https://pesara.ke/social/YYYY-MM-DD.jpg`, made by `python3 tools/social_card.py docs/social/queue/YYYY-MM-DD.md`.
Check: `python3 tools/social_check.py docs/social/queue/*.md` must pass before anything is queued or posted.

## How this playbook changes itself

Every Friday, before writing, the Writer reviews the last 4 weeks: reach, reactions, comments and shares per post (Facebook and Instagram), plus any comments people left. It then edits this file:
- Voice, weekly rhythm, themes and post length: change what the numbers support. Keep what works, drop what doesn't, try one new idea a week.
- Hard rules and the call to action: only add or tighten. Loosening needs Sidney.
- Every change gets one dated line in the Learning log below, with the reason.

## Learning log

- 2026-12-03: playbook started. No posts yet, so no data.
- 2026-12-04: first review. One post out so far (4 Dec, Jumu'ah): Facebook insights not yet available for it; Instagram 1 like, 0 comments. Under 2 weeks of data, so no change.
