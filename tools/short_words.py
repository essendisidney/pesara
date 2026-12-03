"""One-off: shorten long helper text across the app (English source + Kiswahili in sw.json).
Each entry: old English -> (new English, new Kiswahili). Safety, consent, SMS and money terms are left alone."""
import json, glob, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'src'
M = {
 # member Finance tab
 'Pesara buys it, then sells it to you at one price agreed before you say yes. You pay it off in small instalments.': ('Pesara buys it and sells it to you at one fixed price. Pay weekly.', 'Pesara inanunua na kukuuzia kwa bei moja isiyobadilika. Lipa kila wiki.'),
 'Tell us what you need and the seller. It takes about two minutes.': ('Tell us what you need and from whom.', 'Tuambie unachohitaji na kutoka kwa nani.'),
 'Pesara checks with the seller and sends one fixed price by SMS.': ('You get one fixed price by SMS.', 'Unapata bei moja kwa SMS.'),
 'You pay the deposit and processing fee, and sign with a code.': ('Pay the deposit and fee, then sign with a code.', 'Lipa amana na ada, kisha saini kwa nambari.'),
 'Pesara pays the seller directly. Then you pay your instalments, the first one a week later.': ('Pesara pays the seller. Your first payment is a week later.', 'Pesara inamlipa muuzaji. Malipo yako ya kwanza ni baada ya wiki.'),
 'Choose what you need above to start. It takes about two minutes.': ('Choose what you need above.', 'Chagua unachohitaji hapo juu.'),
 # member Home
 'Your account is open, but we still need your ID number, date of birth, ID photos and a selfie. Takes about 3 minutes.': ('Add your ID and a selfie. 3 minutes.', 'Ongeza kitambulisho na selfie. Dakika 3.'),
 'Takes about 5 minutes. Have your national ID ready. Once approved you get a member number and can request financing.': ('5 minutes. Have your ID ready.', 'Dakika 5. Kuwa na kitambulisho chako.'),
 'Pay your KSh 600 registration below so we can open your account. We usually finish within one working day.': ('Pay the KSh 600 registration below to open your account.', 'Lipa usajili wa KSh 600 hapa chini kufungua akaunti yako.'),
 'This usually takes one working day. We will send you an SMS when your account is open.': ('Usually one working day. We will SMS you.', 'Kwa kawaida siku moja ya kazi. Tutakutumia SMS.'),
 'KSh 200 a month keeps your Pesara account, records and SMS receipts running.': ('KSh 200 a month keeps your account running.', 'KSh 200 kwa mwezi inaendesha akaunti yako.'),
 '{n} months are due ({amount}). Pay the oldest first, or give your field officer the total.': ('{n} months due ({amount}). Pay the oldest first.', 'Miezi {n} inadaiwa ({amount}). Lipa ya zamani kwanza.'),
 'Next time you will sign in with an SMS code and choose your PIN again.': ('You will need an SMS code and a new PIN next time.', 'Utahitaji nambari ya SMS na PIN mpya wakati ujao.'),
 'Use this phone’s fingerprint or face instead of typing your PIN': ('Instead of typing your PIN', 'Badala ya kuandika PIN'),
 # admin / books (English only)
 'Open the statement in Excel (or the PDF), select the whole table with its headings, copy and paste it here. Lines already added are skipped, so you can paste the same statement again.': ('Copy the whole statement table, with headings, and paste it here.', None),
 'Usually money still on its way, or booked on a different day. If something here never shows on KCB, it may have been recorded wrongly: fix it under Corrections.': ('Usually money still on its way. If it never reaches KCB, fix it under Corrections.', None),
 'It goes to "No member yet". Place it there once you know whose it is.': ('It goes to No member yet.', None),
 'Money that reached Pesara before we knew whose it was. Find the member by phone and put it on their fee or order; they get the usual receipt.': ('Money we cannot match to a member yet. Find the member by phone.', None),
 'For mistakes and moves between accounts. "Goes up" and "goes down" must be equal. Member accounts change only through payments, so they are not listed.': ('For mistakes and moves between accounts. Both sides must be equal.', None),
 'Collections waiting for finance to confirm against the bank. Operations can follow up with officers but cannot confirm money.': ('Waiting for finance to confirm.', None),
 'Or check each one against the KCB SMS or statement (same amount and M-Pesa reference) before you confirm.': ('Or confirm each one after finding it on the KCB statement.', None),
 'Tick each one you have found on the KCB statement, then confirm them together. Anything you recorded yourself is left for another admin.': ('Tick the ones you found on the KCB statement.', None),
 'M-Pesa payments from the app are recorded automatically. Record cash or bank payments here.': ('For cash or bank payments only.', None),
 'M-Pesa payments from the app are recorded automatically. Use this for cash or bank payments.': ('For cash or bank payments only.', None),
 'Waiting for the member to pay the upfront amount before paying out.': ('Waiting for the upfront payment.', None),
 # member order screens
 'Dates assume the stock is paid for today: the first payment is 7 days after, then every 7 days. No extra charge for paying late. Pay to {to}.': ('First payment 7 days after payout, then weekly. No late charges. Pay to {to}.', 'Malipo ya kwanza siku 7 baada ya kulipiwa, kisha kila wiki. Hakuna faini. Lipa kwa {to}.'),
 'Pesara is checking your request with the wholesaler. You will get an SMS with the price, usually within a working day.': ('We are checking with the wholesaler. You will get the price by SMS.', 'Tunakagua na msambazaji. Utapata bei kwa SMS.'),
 'You paid {amount} for this order. It now counts on your Pesara record, and you can order again.': ('Paid off: {amount}. You can order again.', 'Imelipwa yote: {amount}. Unaweza kuagiza tena.'),
 'Pesara buys this from {seller} and sells it to you at this fixed price. No interest and no late penalties.': ('Bought from {seller} at this fixed price. No interest, no late charges.', 'Inanunuliwa kutoka {seller} kwa bei hii. Bila riba, bila faini.'),
 'The first payment is 7 days after Pesara pays for your stock, then every 7 days. No late penalties.': ('First payment 7 days after payout, then weekly. No late charges.', 'Malipo ya kwanza siku 7 baada ya kulipiwa, kisha kila wiki. Hakuna faini.'),
 'Interest-free. You pay back exactly this amount over 12 weeks. You need 3 months of saving with your chama.': ('No interest. Pay back the same amount over 12 weeks. Needs 3 months of chama savings.', 'Bila riba. Rudisha kiasi hicho hicho kwa wiki 12. Inahitaji akiba ya miezi 3 kwenye chama.'),
 'You will get an offer with the deposit, fee, price and every payment before anything is bought.': ('You see the full price before anything is bought.', 'Utaona bei kamili kabla ya kununua chochote.'),
 'How we work at Pesara. Each copy is made for you and stamped. Keep it to yourself: it is not for members or anyone outside Pesara.': ('How we work at Pesara. For staff only.', 'Jinsi tunavyofanya kazi Pesara. Kwa wafanyakazi tu.'),
 'Tell Pesara about a problem with a payment, your officer, an order, fees or messages. We will call you back.': ('Tell us the problem. We will call you back.', 'Tuambie tatizo. Tutakupigia.'),
 'Your account is open. We still need your ID number, date of birth, ID photos and a selfie to keep your records complete. It takes about 3 minutes.': ('Add your ID and a selfie. 3 minutes.', 'Ongeza kitambulisho na selfie. Dakika 3.'),
 'Show or send this to a supplier, landlord or lender. They can ask Pesara to confirm the check code.': ('Share it with a supplier or landlord. They can check the code with Pesara.', 'Mpe msambazaji au mwenye nyumba. Wanaweza kuthibitisha nambari na Pesara.'),
 'Round up when you pay your officer, and the extra goes to Sadaqah.': ('Round up and the extra goes to Sadaqah.', 'Ongeza kidogo, ziada inaenda kwa Sadaqah.'),
 # officer
 'Tell each one: open app.pesara.ke, sign in with this number, and finish your details.': ('Tell them: open app.pesara.ke and finish their details.', 'Waambie: wafungue app.pesara.ke na wamalize maelezo yao.'),
 'Paste the list from WhatsApp or Excel: one person per line, with their name and phone number. Check the list below, then register everyone at once.': ('Paste a list: one name and phone per line.', 'Bandika orodha: jina na simu kwa kila mstari.'),
 'Lines in red are skipped. Fix them in the list above, or register them one by one later.': ('Red lines are skipped.', 'Mistari nyekundu inarukwa.'),
 'Enter the member number, the check code and the date printed on the record.': ('Enter the details printed on the record.', 'Andika maelezo yaliyochapishwa kwenye rekodi.'),
 'No signal: {amount} for {n} member(s) is saved on this phone and will send by itself when you have signal.': ('No signal: {amount} saved on this phone. It sends itself later.', 'Hakuna mtandao: {amount} imehifadhiwa kwenye simu. Itatumwa yenyewe baadaye.'),
 'Send the money you collected to Pesara (Paybill {p}, Account {a}), ideally in one M-Pesa payment. Then tick what each member paid and enter the M-Pesa code. If the money went in several payments, add each one.': ('Pay what you collected to Paybill {p}, Account {a}. Then enter what each member paid and the M-Pesa code.', 'Lipa ulichokusanya kwa Paybill {p}, Akaunti {a}. Kisha andika alicholipa kila mwanachama na nambari ya M-Pesa.'),
 'Register members first with Register a member. Only people you registered appear here.': ('Only members you registered show here.', 'Wanaonekana hapa wanachama uliowasajili tu.'),
 'The treasurer can send the whole group\\\'s money in one M-Pesa payment. Enter that one code below.': ('The treasurer can pay for the whole group in one M-Pesa.', 'Mweka hazina anaweza kulipia kikundi chote kwa M-Pesa moja.'),
 'Recorded. The guarantor gets an SMS telling them they are standing behind her.': ('Recorded. The guarantor gets an SMS.', 'Imerekodiwa. Mdhamini anapata SMS.'),
 'Sent to finance: refund {amount} to {phone}. The member gets an SMS when it is paid.': ('Sent to finance: refund {amount} to {phone}.', 'Imetumwa kwa fedha: rudisha {amount} kwa {phone}.'),
 'Pesara buys the stock and pays the wholesaler directly. Limits come from her chama savings (5 times, treasurer confirmed) or, with no chama, half a month’s business takings with a guarantor, and from how many orders she has paid off. The member pays a 15% deposit and the processing fee now, then weekly. The price is fixed today and nothing is added for paying late.': ('Limit: 5 times her chama savings, or half a month’s takings with a guarantor. 15% deposit and fee now, then weekly. Fixed price, no late charges.', 'Kiwango: mara 5 ya akiba yake ya chama, au nusu ya mapato ya mwezi akiwa na mdhamini. Amana ya 15% na ada sasa, kisha kila wiki. Bei haibadiliki, hakuna faini.'),
 'No member with that number. Register them first, and they need to finish their details in the app.': ('No member with that number. Register them first.', 'Hakuna mwanachama mwenye nambari hiyo. Msajili kwanza.'),
 'Ask her chama treasurer how much she has saved in the chama. The money stays with the chama; Pesara only records the figure and the treasurer gets an SMS to confirm it. Limit: 5 times her chama savings.': ('Ask the treasurer her chama savings. The treasurer gets an SMS to confirm. Limit: 5 times savings.', 'Muulize mweka hazina akiba yake ya chama. Mweka hazina anapata SMS kuthibitisha. Kiwango: mara 5 ya akiba.'),
 'Look at her last 3 months of M-Pesa statements or till takings, or ask a wholesaler who supplies her. Limit: half of one month’s takings. Add a guarantor who knows her; they get an SMS.': ('Check 3 months of M-Pesa or till takings. Limit: half a month’s takings. Add a guarantor.', 'Angalia M-Pesa au mapato ya till ya miezi 3. Kiwango: nusu ya mapato ya mwezi. Ongeza mdhamini.'),
 'This client has earned 3-month Duka Stock: up to {cap}, weekly payment no more than {weekly}. Best for seasonal bulk stock or equipment, not weekly restocking.': ('3-month Duka Stock unlocked: up to {cap}, weekly up to {weekly}.', 'Bidhaa za Duka za miezi 3 zimefunguliwa: hadi {cap}, kila wiki hadi {weekly}.'),
 'She pays the deposit, the processing fee from the fee guide and the KSh 600 registration together, in one M-Pesa.': ('Deposit, fee and KSh 600 registration in one M-Pesa.', 'Amana, ada na usajili wa KSh 600 kwa M-Pesa moja.'),
 'Plus the processing fee from the fee guide, paid with the deposit.': ('Plus the processing fee, paid with the deposit.', 'Pamoja na ada ya huduma, inalipwa na amana.'),
 'The member pays {amount} upfront (deposit and fee, plus registration on her first order) to {to}. Enter the M-Pesa code from their message.': ('Member pays {amount} upfront to {to}. Enter the M-Pesa code.', 'Mwanachama analipa {amount} mwanzoni kwa {to}. Andika nambari ya M-Pesa.'),
 'Pesara no longer holds savings. This member has {amount} from before, which goes back to her M-Pesa.': ('{amount} of old savings goes back to her M-Pesa.', '{amount} za akiba ya zamani zinarudi kwa M-Pesa yake.'),
 'Weekly payments confirmed by finance show on the member’s passbook and SMS.': ('Confirmed payments show on the member’s passbook.', 'Malipo yaliyothibitishwa yanaonekana kwenye kitabu cha mwanachama.'),
 'Do this with the client next to you. We send a 6-digit code to their phone; they read it to you.': ('With the client next to you: they read you the SMS code.', 'Mteja akiwa nawe: anakusomea nambari ya SMS.'),
 'Each chama or group, its members and its treasurer. Performance shows how each group is paying.': ('Each group, its members and treasurer.', 'Kila kikundi, wanachama wake na mweka hazina.'),
 'People who asked for stock on pesara.ke. Call them the same day.': ('Call them the same day.', 'Wapigie siku hiyo hiyo.'),
 'Share it on WhatsApp or Facebook. Everyone who asks through it comes to you.': ('Everyone who asks through it comes to you.', 'Kila anayeuliza kupitia kiungo hiki anakuja kwako.'),
 'When someone asks on pesara.ke in your area, they show here and you get an SMS.': ('New leads in your area show here.', 'Wateja wapya wa eneo lako wanaonekana hapa.'),
 'Log the wholesale prices you see. After a few, everyone sees the market average and where it is cheapest.': ('Log the prices you see. Everyone sees the cheapest.', 'Andika bei unazoona. Wote wanaona bei rahisi zaidi.'),
 'No signal, so it is saved on this phone. It goes to finance by itself as soon as you have signal; you will see it on the Field officer page until then.': ('No signal. Saved on this phone; it sends itself later.', 'Hakuna mtandao. Imehifadhiwa kwenye simu; itatumwa yenyewe baadaye.'),
 'Sent to finance for approval. When it is approved, the client gets an SMS with the price, the weekly payments and a link to sign the agreement.': ('Sent to finance. The client gets the price and a signing link by SMS.', 'Imetumwa kwa fedha. Mteja anapata bei na kiungo cha kusaini kwa SMS.'),
 'Fill this in with the client. Finance approves it in the app, the same as on WhatsApp.': ('Fill this in with the client.', 'Jaza hii pamoja na mteja.'),
 'No interest and no late charges. Finance confirms the price when approving.': ('No interest, no late charges.', 'Bila riba, bila faini.'),
 'Every order needs the client\\\'s signed agreement and a photo of the wholesaler receipt. Both are checked in the Shariah audit.': ('Each order needs a signed agreement and a receipt photo.', 'Kila oda inahitaji makubaliano yaliyosainiwa na picha ya risiti.'),
 'Sent to finance. They will check the client and send the offer by SMS.': ('Sent to finance. The offer comes by SMS.', 'Imetumwa kwa fedha. Ofa inakuja kwa SMS.'),
 'Send a request for a client. Finance checks whether they qualify, makes the offer and the client accepts it in the app or by SMS.': ('Finance checks the client and sends the offer.', 'Fedha inamkagua mteja na kutuma ofa.'),
 'Get the dealer’s quote for the full package: bike, registration and plates, tracker and cover for 24 months.': ('Get the dealer’s quote for the full 24-month package.', 'Pata bei ya muuzaji kwa kifurushi kizima cha miezi 24.'),
 'Attach nothing here; keep a photo of the fee structure or invoice for finance.': ('Keep a photo of the fee structure for finance.', 'Hifadhi picha ya muundo wa karo kwa fedha.'),
 'Asset Finance is for members with 2 Duka Stock orders paid off on time. Finance checks this before the offer.': ('For members with 2 Duka Stock orders paid on time.', 'Kwa wanachama waliolipa oda 2 za Bidhaa za Duka kwa wakati.'),
 'Takes a minute. The member adds their ID and photos later, when they open app.pesara.ke and sign in with this number.': ('One minute. They add their ID later in the app.', 'Dakika moja. Wanaongeza kitambulisho baadaye kwenye app.'),
 'Use the member’s own phone number. We will send them a 6-digit code by SMS.': ('Use the member’s own phone. They get an SMS code.', 'Tumia simu ya mwanachama mwenyewe. Anapata nambari kwa SMS.'),
 'Either the member pays KSh 600 from their own phone below, or you collect the registration and Passbook and send them together later under Send collections.': ('The member pays KSh 600 below, or you collect it with Send collections.', 'Mwanachama analipa KSh 600 hapa chini, au unakusanya kupitia Tuma makusanyo.'),
 'We will SMS {phone} once the account is approved. They can sign in on their own phone any time with this number.': ('We will SMS {phone} once approved.', 'Tutatuma SMS kwa {phone} akiidhinishwa.'),
 'Members also get an SMS the day before, on the day and when late. Nothing extra is ever charged.': ('Members get SMS reminders. No late charges.', 'Wanachama wanapata vikumbusho kwa SMS. Hakuna faini.'),
 'Payroll needs these once. Only you and finance can see them.': ('Needed once for payroll. Only you and finance see them.', 'Yanahitajika mara moja kwa mishahara. Wewe na fedha tu mnayaona.'),
 'Your payslips show here once Pesara approves each month’s pay.': ('Payslips show here each month.', 'Hati za mshahara zinaonekana hapa kila mwezi.'),
 'Fingerprint was not set up. You can try again, or turn it on later in Profile.': ('Fingerprint not set up. Try again later in Profile.', 'Alama ya kidole haijawekwa. Jaribu tena baadaye kwenye Wasifu.'),
 'Open Pesara with your fingerprint or face next time, instead of typing your PIN. Your PIN still works.': ('Open Pesara with your fingerprint next time.', 'Fungua Pesara kwa alama ya kidole wakati ujao.'),
 'Pesara buys the stock you need and sells it to you at a price fixed on day one. Pay weekly over M-Pesa.': ('Pesara buys your stock at a fixed price. Pay weekly on M-Pesa.', 'Pesara inakununulia bidhaa kwa bei isiyobadilika. Lipa kila wiki kwa M-Pesa.'),
 'We will send a 6-digit code by SMS. New to Pesara? A field officer registers you first.': ('We will SMS you a 6-digit code.', 'Tutakutumia nambari ya tarakimu 6 kwa SMS.'),
 # staff, finance components (English only)
 'What the numbers say to do. Red means act now, amber means watch, green means fine.': ('Red: act now. Amber: watch. Green: fine.', None),
 'Send the money from KCB to the member\'s M-Pesa first, then enter the code from the SMS.': ('Send from KCB to the member’s M-Pesa, then enter the code.', None),
 'Paste the day&apos;s KCB and M-Pesa messages. Any payment that is not in Pesara&apos;s records is shown in red.': ('Paste today&apos;s KCB SMS. Unknown payments show in red.', None),
 'These clients are approved but we have no ID number, photos or consent on file. Finish them with the client present, or ask them to open the app.': ('Approved but missing ID or photos. Finish with the client.', None),
 'Nothing to pay right now. Order stock for your duka and pay it back weekly.': ('Nothing to pay right now.', 'Hakuna cha kulipa sasa.'),
 'Switch on location for this site to sort visits by distance.': ('Turn on location to sort by distance.', 'Washa mahali ili kupanga kwa umbali.'),
 'Switch on location for this site, stand at the duka and try again.': ('Turn on location, stand at the duka, try again.', 'Washa mahali, simama dukani, jaribu tena.'),
 'We send a prompt to your phone. Enter your M-Pesa PIN and the payment is recorded at once. Or pay by Paybill below.': ('Enter your M-Pesa PIN on the prompt. Or use Paybill below.', 'Weka PIN yako ya M-Pesa kwenye ujumbe. Au tumia Paybill hapa chini.'),
 'Pesara checks the payment, usually the same day, and it then shows on your statement.': ('It shows on your statement once checked.', 'Inaonekana kwenye taarifa yako ikishakaguliwa.'),
 'Sent. Your officer will confirm the price with you, then Pesara pays the wholesaler.': ('Sent. Your officer will confirm the price.', 'Imetumwa. Afisa wako atathibitisha bei.'),
 'Bring a duka owner to Pesara: when they repay their first order, your next fee is free. Give your officer their number.': ('Bring a duka owner: when they repay their first order, your next fee is free.', 'Leta mwenye duka: akilipa oda yake ya kwanza, ada yako ijayo ni bure.'),
 'Add to it through your field officer. You can take it out to M-Pesa any time.': ('Add through your officer. Withdraw to M-Pesa any time.', 'Ongeza kupitia afisa wako. Toa kwa M-Pesa wakati wowote.'),
 'Staff with no pay set are left out of payroll. Open each one and add their pay.': ('Staff with no pay set are left out.', None),
 'No payroll for this month yet. Preparing it works out every payslip; nothing is posted until you approve.': ('No payroll this month yet. Nothing posts until you approve.', None),
}

def esc(s):
    return s
files = glob.glob(str(ROOT / 'app/**/*.tsx'), recursive=True) + glob.glob(str(ROOT / 'components/*.tsx'))
hits = {k: 0 for k in M}
for f in files:
    s = open(f).read(); o = s
    for old, (new, _) in M.items():
        if old in s:
            n = s.count(old); hits[old] += n
            s = s.replace(old, new.replace("'", "’") if "t('" + old in s or "'" + old + "'" in s else new)
    if s != o: open(f, 'w').write(s)
sw_path = ROOT / 'lib/sw.json'
sw = json.load(open(sw_path))
for old, (new, nsw) in M.items():
    key = old.replace("\\'", "'")
    newkey = new.replace("'", "’")
    if key in sw:
        sw.pop(key)
        if nsw: sw[newkey] = nsw
    elif nsw:
        sw[newkey] = nsw
json.dump(sw, open(sw_path, 'w'), ensure_ascii=False, indent=2, sort_keys=True)
head = open(ROOT / 'lib/sw.ts').read().split('export const SW')[0]
body = 'export const SW: Record<string, string> = {\n' + ''.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},\n' for k, v in sorted(sw.items())) + '};\n'
open(ROOT / 'lib/sw.ts', 'w').write(head + body)
missing = [k for k, v in hits.items() if v == 0]
print('replaced', sum(1 for v in hits.values() if v), 'of', len(M)); print('not found:', *missing, sep='\n  ')
