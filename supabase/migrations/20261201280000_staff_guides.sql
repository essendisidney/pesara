-- Staff guides, readable only by the staff they are for. The app turns them into a stamped PDF on the phone,
-- so no copy sits on a public web address.
create table public.staff_guides (
  slug text primary key,
  title text not null,
  audience text[] not null,
  edition text not null,
  body text not null,
  updated_at timestamptz not null default now()
);
alter table public.staff_guides enable row level security;
revoke all on public.staff_guides from anon;
create policy "staff read their guides" on public.staff_guides for select to authenticated using (
  (select public.is_admin())
  or ('operations' = any(audience) and (select public.is_operations()))
  or ('officer' = any(audience) and (select public.is_officer()))
);

insert into public.staff_guides (slug, title, audience, edition, body) values
('head-of-operations', 'Head of Operations guide', array['operations'], 'Edition 1, December 2026', $guide$## Your job

You run the field: members, field officers and the collections they bring in. Finance runs the money: Sidney Essendi, the owner, and Jamila Sophia, who for now approves all stock orders. Keep that split in mind every day. It is how Pesara keeps member money safe.

**What you own**

- **Members.** Who joins, that their details are true, that they are approved or turned down quickly, and that their complaints are answered.
- **Field officers.** Their daily work, their targets, their conduct and the members they look after.
- **Collections.** That every shilling a member pays reaches Pesara's KCB account with the right M-Pesa reference, and that officers send in their collections the same day.
- **Repayments.** That members pay their weekly amounts on time, and that anyone falling behind gets a call and a plan.

What you do not do, by design: confirm money against the bank, make stock offers, pay suppliers, waive fees, run payroll or read the books. The app does not let the operations role do these. If something needs one of them, send it to finance.

You report to Sidney. The field officers report to you.

## How Pesara works

Pesara buys stock for small shops and sells it to them at a price fixed on day one, paid back weekly over M-Pesa. It is a Murabaha sale, not a loan: no interest, no late fees, ever.

**Duka Stock, step by step**

1. The member asks for stock and names the supplier.
2. The member pays a deposit (15% of the cost) and a processing fee to the Pesara paybill.
3. Pesara pays the supplier. Sometimes it sends the money to the member to buy as Pesara's agent (wakil); then the member must bring the supplier's receipt.
4. The member pays the fixed price in 4 weekly payments. The first is due 7 days after Pesara pays the supplier.

**A KSh 5,000 order, worked out**

| Item | KSh |
| --- | --- |
| Cost of stock | 5,000 |
| Deposit paid first | 750 |
| Processing fee paid first | 500 |
| Pesara's profit, fixed | 510 |
| Price to pay weekly (5,000 - 750 + 510) | 4,760 |
| Each of the 4 weekly payments | 1,190 |

**Member fees.** KSh 600 registration (once), KSh 100 for a printed Passbook (optional), and KSh 200 a month from the month they join. If the monthly fee is still unpaid after the 5th, a new stock order waits until it is cleared. There is never a penalty.

**Where all money goes.** KCB Paybill 522522, account 1358798931. Nothing else.

**Rules that must never be broken**

- No interest, no penalty, no fee that is not in the fee guide.
- Pesara owns the stock until it is delivered. Agents buy only what is listed and bring the receipt.
- A member who cannot pay gets a new plan, not a charge.

## Your first week

**Day 1: get into the app**

- [ ] Sidney adds your number to the operations list and your staff file. You cannot sign in before this: joining is by invitation.
- [ ] Open app.pesara.ke in Chrome or Safari, tap Add to Home screen, sign in with your number and the SMS code.
- [ ] Choose a 4-digit PIN and switch on fingerprint. Never share either.
- [ ] Profile > My work: read and sign your employment contract with the SMS code.

**Days 1-2: meet the team**

- [ ] Sidney Essendi, owner and finance.
- [ ] Jamila Sophia, staff, who approves stock orders for now.
- [ ] Field officers: Yusuf Mohammed, Mary Murunga, Irene Zipporah Amota, Aisha Abubakar and Amina Abdullahi. Go out with each one for at least half a day.

**Days 2-5: clear what is open today**

- [ ] Get every field officer signed in to the app. Mary, Irene, Aisha and Amina had not signed in yet on 1 Dec 2026.
- [ ] Get the 5 stock agreements signed (Jamila, Khadija, Bora, Emmanuel, Rose).
- [ ] Collect the KSh 600 registration still owed by Bora Jego Hamisi and Rose Tala.
- [ ] 17 people paid registration to officers but have no phone number on record (Godwin, Chaka, Alex, Bakari, Fatima, Winston, Michael, Lea, Binti and others). Have their officer register each one with their number so the payment links to them.
- [ ] Read every open complaint and enquiry in the app and answer or assign it.

## Every day

About 30 minutes in the morning and 15 in the evening, all in the app under Operations.

**Morning, by 9:00**

1. **Overview:** read the counts at the top: members waiting, collections waiting, complaints.
2. **Members:** approve or turn down everyone waiting. Check the ID photos match the name and the shop details make sense. Turn down with a clear reason.
3. **Performance:** who is late on a weekly payment. Give each late member's officer the names to visit or call today.
4. **Complaints and Enquiries:** answer anything new within the working day.

**During the day**

- Be reachable for officers in the field. Most problems are a member who paid to the wrong number or forgot the reference.
- Officers send in each day's collection with the M-Pesa reference. Collections shows them waiting; finance confirms them against the bank.

**Evening, before 18:00**

1. **Collections:** every officer who collected today has sent it in. Chase anyone who has not.
2. **Field officers:** who was active today, who registered members, who collected.
3. Send Sidney a short note: new members, money collected, anyone late, any problem.

## Every week and every month

| When | What you do | Who acts in the app |
| --- | --- | --- |
| Monday | Plan the week with each officer: who to register, who to visit, who is due | You |
| Friday | Review each officer's week: members registered, money collected, on-time rate | You |
| Friday | Confirm which officers earned their weekly facilitation (KSh 2,500) | You confirm, finance pays |
| Every week | Weekly payments fall due: chase anyone who missed one within 2 days | You and the officers |
| 1st of the month | The KSh 200 monthly fee falls due for every member | Automatic |
| By the 5th | Members clear the monthly fee, or new orders wait. Staff pay goes out | Finance pays staff |
| By the 9th | PAYE, NSSF, SHIF, housing levy and NITA go to the government | Finance |
| Last week of the month | Propose each officer's targets for next month | You propose, finance sets them |
| End of the month | One page to Sidney: members, collections, late payers, officer ranking, problems | You |

Leave: staff ask for leave in the app under Profile > My work. Tell Sidney if it clashes with field work; he approves it.

## How the main jobs are done

**A new member joins**

1. The officer meets the person at their shop and checks the business is real.
2. The officer registers them in the app (Field officer > Register), with their name, phone number, type of business and town. Only a registered number can sign in.
3. The member pays KSh 600 registration (and KSh 100 if they want a Passbook) to Paybill 522522, account 1358798931, in front of the officer.
4. The member signs in, adds their ID details, ID photos and shop details.
5. You approve or turn them down under Members, the same day.

**A stock order**

1. The member asks for stock in the app, or the officer helps them.
2. Jamila Sophia checks it and approves it with an offer at the fixed price. For now she approves all stock orders, except her own, which Sidney approves.
3. The member accepts, pays the deposit and processing fee, and signs the agreement in the app with an SMS code.
4. Finance pays the supplier. If the member buys as Pesara's agent, the officer collects the supplier's receipt within 2 days and uploads it.
5. Weekly payments start 7 days later.

[[FLOW]]

Your part: make sure the member understands the price and the weekly amount before they accept, that the agreement is signed, and that the receipt comes back.

**Money collected in the field**

1. Members pay to Paybill 522522 from their own phone wherever they can. Where an officer takes registration, Passbook or monthly fees in cash, the officer pays the total into Paybill 522522 the same day. Weekly stock payments always go from the member's own phone. Nothing is ever sent to an officer's M-Pesa number.
2. The officer records the collection in the app the same day: the M-Pesa code, the amount and which members it is for.
3. It shows under Collections as waiting. Finance checks it against KCB and confirms it. You chase officers whose collections are missing or do not match.

**A member is late**

1. Day 1 late: the officer calls or visits. Most late payers simply forgot.
2. Day 3: you call the member. Find out why.
3. Day 7: agree a new plan with the member and tell finance so the schedule is updated. Where the agreement names a guarantor or chama treasurer, they may be told.
4. Never threaten, never add a charge, never take goods back on your own.

**A complaint**

Log it in the app if the member has not. Answer within the working day. Anything about money taken or wrongly recorded goes to finance at once, with the M-Pesa code.

## Managing field officers

Each officer is judged on three numbers a month, shown on their scorecard in the app. They see their own under Profile > My work; you see everyone under Performance.

| Measure | What it counts |
| --- | --- |
| Members registered | New members they registered this month |
| Client payments collected | Weekly payments received from their members |
| Paid on time | Share of their members' payments that came in by the due date |

Officers are paid KSh 20,000 a month take-home, plus KSh 2,500 a week in facilitation for field costs. Pay goes out by the 5th of the next month.

**Conduct you enforce.** An officer must never receive member money on their own phone, take a gift from a member or supplier, charge any fee not in the fee guide, or promise anything Pesara has not approved. Any of these is gross misconduct. Report it to Sidney the same day.

**A new officer.** Send Sidney their name, phone number, start date and area. He creates their staff file and officer access; they sign their contract in the app. Their pay counts from their start date. Train them in the field for their first week.

**An officer leaves.** Tell Sidney their last day, the reason, and which officer takes over their members. In one step he ends their employment, removes their access and moves their members to the new officer. Their last pay covers the days they worked.

**Leave.** 21 days a year, built up at 1.75 days a month. Sundays do not count. Unpaid leave comes off that month's pay.

## Security and confidentiality

Pesara competes with other platforms that would like to see how we work. Treat what is in the app as confidential.

- **Joining is by invitation.** A number can only make an account if an officer registered it or Sidney invited it. Do not invite anyone you have not met, and do not register a number for someone you cannot place.
- **Your PIN and SMS codes are yours.** Pesara never asks for them. Anyone who does is attempting fraud.
- **No screenshots or forwards** of member lists, figures or staff pay. Sensitive screens carry a faint mark with your number and the time, so a leaked picture shows whose phone it came from.
- **Member data stays in the app.** No copying ID numbers, photos or phone numbers into WhatsApp groups or notebooks. This follows the Data Protection Act, 2019.
- **All money goes to Paybill 522522.** If a member says they sent money to an officer's own M-Pesa number, or paid cash and it never reached the paybill, tell Sidney at once.
- **Lost or changed phone.** Tell Sidney straight away so your access can be closed and moved.
- **Someone leaves.** Tell Sidney the same day. Access is removed in one step.

The app checks itself every morning and texts Sidney if anything is wrong. Anything unusual you notice, such as a member you do not know or a payment you cannot place, tell him too.

## Numbers to watch

These are starting points. Agree the final ones with Sidney in your first month.

| Number | Healthy | Act when | What you do |
| --- | --- | --- | --- |
| Weekly payments paid on time | 95% or more | Below 90% | Go through late members with each officer the same day |
| Money on orders 7+ days late | Close to zero | Any member | Call them yourself and agree a new plan |
| Collections sent in the same day | All of them | One missing by evening | Call the officer before they go home |
| Members waiting for approval | Cleared daily | Anyone waiting over 1 day | Approve or turn down today |
| Supplier receipts from agents | Within 2 days | Over 2 days | Officer visits and uploads it |
| Open complaints | Answered daily | Over 1 day | Answer or pass to finance |
| Members registered per officer | At target | Under half of target by mid-month | Plan field days with that officer |
| Monthly fee unpaid after the 5th | Few members | Many members | Officers remind members; new orders wait |

## Formulas

Every stock order is worked out the same way. The app does these sums for you; use them to explain a price to a member or check one by hand.

**A stock order**

| What | Formula | KSh 10,000 order, 30-day plan |
| --- | --- | --- |
| Deposit | 15% x cost (staff: 0) | 1,500 |
| Amount financed | cost - deposit | 8,500 |
| Pesara's profit | financed x 12% (30-day plan) or 10% (14-day plan) | 1,020 |
| Price to pay | financed + profit | 9,520 |
| Weekly payment | price / 4 (30-day) or / 2 (14-day) | 2,380 |
| Processing fee | from the fee bands below (staff: 0) | 1,000 |
| Paid before the stock is bought | deposit + processing fee (+ 600 registration on a first order) | 2,500 |
| Balance still owed | price - paid so far (before the first payment) | 9,520 |

Quick check: the price is always (cost - deposit) x 1.12 on the 30-day plan, and x 1.10 on the 14-day plan.

**Processing fee bands (by cost of stock)**

| Cost of stock (KSh) | Fee (KSh) |
| --- | --- |
| Up to 5,000 | 500 |
| 5,001 to 15,000 | 1,000 |
| 15,001 to 20,000 | 1,500 |
| 20,001 to 30,000 | 2,000 |
| 30,001 to 50,000 | 3,000 |
| 50,001 to 70,000 | 4,000 |
| Over 70,000 | 5,000 |

**Members, officers and staff**

| What | Formula |
| --- | --- |
| Monthly fee owed | 200 x months since joining - 200 x months paid |
| Paid on time | payments made by the due date / payments due x 100 |
| Officer's target progress | actual / target x 100 |
| Part-month pay | monthly pay x days worked / days in the month |
| Annual leave earned | 1.75 x months worked this year (21 a year) |
| Leave days taken | days off, Monday to Saturday (Sundays not counted) |

## Quick reference

| What | Where or what |
| --- | --- |
| The app | app.pesara.ke (add to Home screen) |
| The website | pesara.ke, in English and Kiswahili |
| Where members pay | KCB Paybill 522522, account 1358798931 |
| Owner and finance | Sidney Essendi, 0722 210 711 |
| Stock order approvals, for now | Jamila Sophia, 0704 770 221 |
| Members, approvals | Operations > Members |
| Who is late | Operations > Performance |
| Field collections | Operations > Collections |
| Officers and facilitation | Operations > Field officers |
| Complaints, enquiries | Operations > Complaints, Enquiries |
| Your contract, payslips, leave | Profile > My work |
| Language and light or dark look | Profile |

**Words we use**

- **Duka Stock.** Stock Pesara buys for a member's shop and sells to them at a fixed price.
- **Murabaha.** The Islamic sale behind it: Pesara buys first, then sells at a disclosed, fixed profit.
- **Wakil (agent).** A member who buys the stock on Pesara's behalf with Pesara's money and brings back the receipt.
- **Deposit.** The 15% of the cost the member pays first.
- **Processing fee.** A one-off fee per order for arranging it.
- **Collection.** Money an officer saw members pay to the paybill, recorded in the app with its M-Pesa code.
- **Facilitation.** The officer's weekly KSh 2,500 for field costs.
- **Passbook.** The optional printed record a member can buy for KSh 100.

Questions about anything in this guide: ask Sidney. When the app and this guide disagree, the app is right and this guide needs updating.
$guide$),
('field-officer', 'Field officer guide', array['officer', 'operations'], 'Edition 1, December 2026', $guide$## Your job

You are Pesara in the field. Members meet Pesara through you: you find good shops, register them, explain the price honestly, place their stock orders and make sure every payment reaches Pesara.

- **You report to** the Head of Operations. Until one starts, report to Sidney Essendi.
- **Stock orders are approved by** Jamila Sophia for now.
- **You are paid** KSh 20,000 a month take-home, by the 5th of the next month, plus KSh 2,500 a week in facilitation for transport and airtime.
- **Your app** is app.pesara.ke. Your screens are under Field officer.

## What Pesara sells and how to explain it

Pesara buys stock for a member's shop and sells it to them at a price fixed on day one. They pay it back weekly over M-Pesa. It is a Murabaha sale, not a loan: no interest and no late fees, ever.

**How to explain it in one breath:** "Pesara buys the stock you need from your wholesaler. You pay a small deposit and a fee today, then the price in weekly payments. The price is fixed today and never goes up, even if you pay late."

**The price, worked out**

| What | Formula | KSh 10,000 order, 30-day plan |
| --- | --- | --- |
| Deposit | 15% x cost | 1,500 |
| Amount financed | cost - deposit | 8,500 |
| Pesara's profit | financed x 12% (30 days) or 10% (14 days) | 1,020 |
| Price to pay | financed + profit | 9,520 |
| Weekly payment | price / 4 (30 days) or / 2 (14 days) | 2,380 |
| Processing fee | from the fee guide in the app | 1,000 |
| Paid today | deposit + processing fee | 2,500 |

Quick check: price = (cost - deposit) x 1.12 on the 30-day plan. The Price calculator in the app does all of this for you; show the member the screen.

**Member fees:** KSh 600 registration (once), KSh 100 for a printed Passbook (optional), KSh 200 a month from the month they join. If the monthly fee is still unpaid after the 5th, a new stock order waits until it is cleared. There is never a penalty.

**All money goes to KCB Paybill 522522, account 1358798931.**

## Your day

**Morning**

1. Open the app, Field officer, Repayments: due and late. Note who is due today and who is late.
2. Plan your route: late members first, then members due today, then new shops to visit.

**In the field**

- Visit, register and help members with orders. Take the photos and details the app asks for, on the spot.
- Remind members due this week. A friendly reminder the day before saves a late payment.
- Keep a note of every cash fee you take: name, item and amount.

**Before you go home**

1. Pay any cash fees you took today into Paybill 522522 as one payment.
2. Record it under Send collections to Pesara: the M-Pesa code, the total and which members it covers. Do it the same day, every day.
3. Check Repayments again and tell the Head of Operations about anyone still late.

## How the main jobs are done

**Registering a member**

1. Meet the person at their shop. Check the business is real and that they run it.
2. Open Register a member. Use the member's own phone number. The quick form takes a minute: name, number, type of business and town.
3. Registration is KSh 600 (plus KSh 100 for a Passbook). Either the member pays from their own phone in the app, or you take it in cash and send it in that evening under Send collections.
4. Tell the member to open app.pesara.ke, sign in with that number and finish their ID details and photos. Help them if they need it.
5. Operations approves them. Only then can they order stock.

Only numbers you register can join Pesara. Never register a number for someone you have not met.

**Placing a Duka Stock Express order**

1. With the member present, open Duka Stock Express and find them by phone number.
2. Their limit comes from either their chama savings (5 times, the treasurer confirms by SMS) or, with no chama, half a month's business takings with a guarantor who knows them (the guarantor gets an SMS).
3. Enter the stock, the wholesaler and the cost. Show the member the price, the deposit, the fee and the weekly payment on the screen.
4. The member pays the deposit and fee from their own phone and signs the agreement in the app with an SMS code.
5. Pesara pays the wholesaler. If the member buys the stock themselves as Pesara's agent, collect the wholesaler's receipt within 2 days and upload it.
6. Weekly payments start 7 days after Pesara pays for the stock.

**Fees you take in cash**

1. Write down each member, the item (registration, Passbook or monthly fee) and the amount.
2. Pay the total into Paybill 522522 the same day.
3. Record it under Send collections to Pesara with the M-Pesa code and each member it covers. The total must match the members exactly.

**A member is late**

1. Day 1: call or visit. Most people simply forgot.
2. Day 3: the Head of Operations calls them too.
3. Day 7: a new plan is agreed with the member. Where the agreement names a guarantor or chama treasurer, they may be told.
4. Never threaten, never add a charge, never take goods back.

**A complaint**

Open Log a complaint and write what the member said, in their words. Tell the Head of Operations the same day.

## Rules you must never break

Breaking any of these is gross misconduct and ends your job.

- **Never** let a member send money to your own M-Pesa number. Weekly stock payments always go from the member's phone to Paybill 522522.
- **Never** keep cash fees overnight. Pay them in and record them the same day.
- **Never** take a gift or payment from a member or a wholesaler.
- **Never** charge interest or any fee that is not in the fee guide.
- **Never** promise a member stock, a limit or a price before the app shows it.
- **Never** share your PIN or an SMS code. Pesara will never ask for them.
- **Never** screenshot or forward member lists, ID photos or figures. Member data stays in the app (Data Protection Act, 2019).
- **Never** register a number for someone you have not met.

Lost your phone or changed your number? Tell the Head of Operations straight away so your access can be closed and moved.

## Targets, pay and leave

Every month you have three targets, shown on your scorecard under Profile > My work:

| Measure | What it counts |
| --- | --- |
| Members registered | New members you registered this month |
| Client payments collected | Weekly payments received from your members |
| Paid on time | Share of your members' payments that came in by the due date |

| What | Formula |
| --- | --- |
| Target progress | actual / target x 100 |
| Paid on time | payments made by the due date / payments due x 100 |
| Part-month pay | KSh 20,000 x days worked / days in the month |
| Annual leave earned | 1.75 days x months worked (21 days a year) |

- **Payslips** are in the app under Profile > My work, and can be downloaded as a stamped PDF.
- **Leave:** ask in the app under Profile > My work at least a week ahead. Sundays do not count. Unpaid leave comes off that month's pay.
- **Your contract** is in the same place. Read it and sign it with your SMS code.

## Quick reference

| What | Where or what |
| --- | --- |
| The app | app.pesara.ke (add to Home screen) |
| Where members pay | KCB Paybill 522522, account 1358798931 |
| Who is due or late | Field officer > Repayments: due and late |
| Register a member | Field officer > Register a member |
| Place an order | Field officer > Duka Stock Express |
| Work out a price | Field officer > Price calculator |
| Cash fees you took | Field officer > Send collections to Pesara |
| Complaints | Field officer > Log a complaint |
| Fees | Field officer > Fee guide |
| Payslips, leave, contract, targets | Profile > My work |
| Stock order approvals, for now | Jamila Sophia, 0704 770 221 |
| Owner | Sidney Essendi, 0722 210 711 |

**Kwa ufupi (Kiswahili)**

- Pesara inanunua bidhaa za duka la mwanachama na kumuuzia kwa bei isiyobadilika. Hakuna riba wala faini.
- Bei = (gharama - amana) x 1.12 kwa mpango wa siku 30. Malipo ya kila wiki = bei / 4.
- Pesa zote zinaenda Paybill 522522, Akaunti 1358798931. Kamwe si kwa namba yako ya M-Pesa.
- Ada za pesa taslimu: lipa kwenye Paybill siku hiyo hiyo na uziandike kwenye app (Send collections).
- Usichukue zawadi, usiongeze ada, usimpe mtu PIN au nambari ya SMS.
- Sajili tu watu uliokutana nao ana kwa ana.
$guide$)
on conflict (slug) do update set title = excluded.title, audience = excluded.audience, edition = excluded.edition, body = excluded.body, updated_at = now();
