// Questions and answers: one list for the app's Help page and the website's FAQ page (web/faq.html and
// web/sw/faq.html are filled from it by tools/faq-to-web.py). Change an answer here, then re-run that.
// Plain words: say "order", never "loan". Every number must match the app and the price list.

export type Faq = { id: string; en: [string, string]; sw: [string, string] };
export type FaqSection = { id: string; en: string; sw: string; staff?: boolean; items: Faq[] };

export const FAQ: FaqSection[] = [
  {
    id: 'about', en: 'About Pesara', sw: 'Kuhusu Pesara', items: [
      { id: 'what', en: ['What is Pesara?', 'Pesara buys stock and other goods for you and sells them to you at one fixed price, which you pay weekly over M-Pesa. There is no interest, and Pesara never earns from late payment.'],
        sw: ['Pesara ni nini?', 'Pesara inakununulia bidhaa na kukuuzia kwa bei moja isiyobadilika, unayolipa kila wiki kwa M-Pesa. Hakuna riba, na Pesara haipati faida yoyote kutokana na kuchelewa.'] },
      { id: 'halal', en: ['Is Pesara halal?', 'We design every product to Shariah principles. Duka Stock is a Murabaha sale of real goods: we buy first, then sell to you at a price fixed on day one. Qard Hasan is repaid at exactly what you received. Our Shariah Supervisory Board is being appointed and its rulings will be published.'],
        sw: ['Je, Pesara ni halali?', 'Kila bidhaa yetu imeundwa kwa misingi ya Sharia. Duka Stock ni mauzo ya Murabaha ya bidhaa halisi: tunanunua kwanza, kisha tunakuuzia kwa bei iliyowekwa siku ya kwanza. Qard Hasan inalipwa sawa na ulichopokea. Bodi yetu ya Sharia inateuliwa na maamuzi yake yatachapishwa.'] },
      { id: 'everyone', en: ['Is Pesara only for Muslims?', 'No. Pesara is open to everyone who wants a fair, fixed price with no interest.'],
        sw: ['Je, Pesara ni ya Waislamu tu?', 'Hapana. Pesara iko wazi kwa kila mtu anayetaka bei nzuri isiyobadilika bila riba.'] },
      { id: 'markup', en: ['How is your markup different from interest?', 'Interest is charged on money and grows the longer you take. Our markup is profit on a sale of goods we bought first. The price is set before you sign and never goes up, even if you pay late.'],
        sw: ['Faida yenu ina tofauti gani na riba?', 'Riba inatozwa kwa pesa na huongezeka kadiri muda unavyopita. Faida yetu ni ya mauzo ya bidhaa tulizonunua kwanza. Bei inawekwa kabla hujasaini na haipandi kamwe, hata ukichelewa kulipa.'] },
      { id: 'where', en: ['Where does Pesara work?', 'In Mombasa and the coast for now: Mombasa Town and Marikiti, Kisauni, Bamburi, Kilifi, and Likoni down to Lunga Lunga. Joining is by invitation through a Pesara field officer.'],
        sw: ['Pesara inafanya kazi wapi?', 'Kwa sasa Mombasa na pwani: Mombasa mjini na Marikiti, Kisauni, Bamburi, Kilifi, na Likoni hadi Lunga Lunga. Kujiunga ni kwa mwaliko kupitia afisa wa Pesara.'] },
    ],
  },
  {
    id: 'join', en: 'Joining', sw: 'Kujiunga', items: [
      { id: 'how', en: ['How do I join?', 'A Pesara field officer registers you on the spot. You need your ID card, a photo of yourself and your phone number. We check your details, usually within one working day, and send you an SMS.'],
        sw: ['Ninajiungaje?', 'Afisa wa Pesara anakusajili papo hapo. Unahitaji kitambulisho chako, picha yako na nambari yako ya simu. Tunakagua maelezo yako, kwa kawaida ndani ya siku moja ya kazi, na tunakutumia SMS.'] },
      { id: 'cost', en: ['What does it cost to join?', 'KSh 600 registration, paid once, on the day of your first order. A passbook is KSh 100, only if you want one. Chamas pay KSh 200 once for a Group Book.'],
        sw: ['Kujiunga ni bei gani?', 'Usajili ni KSh 600, unalipwa mara moja, siku ya oda yako ya kwanza. Kitabu cha malipo ni KSh 100, ukitaka tu. Vikundi (chama) hulipa KSh 200 mara moja kwa Kitabu cha Kikundi.'] },
      { id: 'monthly', en: ['What is the KSh 200 monthly fee?', 'Every member pays KSh 200 a month, any day in the month. It pays for your account, SMS receipts and officer visits. It is the same for everyone and never grows with what you owe. A missed month just adds up, with no penalty.'],
        sw: ['Ada ya KSh 200 kwa mwezi ni ya nini?', 'Kila mwanachama hulipa KSh 200 kwa mwezi, siku yoyote ya mwezi. Inalipia akaunti yako, risiti za SMS na ziara za afisa. Ni sawa kwa kila mtu na haiongezeki kwa deni lako. Mwezi usiolipwa unaongezwa tu, bila faini.'] },
      { id: 'app', en: ['Do I need the app?', 'It helps, but you can use Pesara with any phone. Payments are on M-Pesa and every receipt comes by SMS. With the app you can see your order, pay in a few taps and download your statement.'],
        sw: ['Je, ninahitaji programu?', 'Inasaidia, lakini unaweza kutumia Pesara kwa simu yoyote. Malipo ni kwa M-Pesa na kila risiti inakuja kwa SMS. Ukiwa na programu unaona oda yako, unalipa kwa haraka na kupakua taarifa yako.'] },
    ],
  },
  {
    id: 'orders', en: 'Orders', sw: 'Oda', items: [
      { id: 'how', en: ['How does an order work?', 'You tell us the stock you need and your wholesaler. We send you the price and the weekly payments by SMS. You pay your share and the processing fee, sign with an SMS code, and we pay your wholesaler. Your first weekly payment is 7 days later.'],
        sw: ['Oda inafanyaje kazi?', 'Unatuambia bidhaa unazohitaji na msambazaji wako. Tunakutumia bei na malipo ya kila wiki kwa SMS. Unalipa sehemu yako na ada ya huduma, unasaini kwa nambari ya SMS, na tunamlipa msambazaji wako. Malipo yako ya kwanza ya wiki ni siku 7 baadaye.'] },
      { id: 'cash', en: ['Can I get cash instead of stock?', 'No. Pesara pays your wholesaler or supplier directly, so the money never passes through your hands. That is what keeps it a sale of goods and not a loan.'],
        sw: ['Naweza kupata pesa taslimu badala ya bidhaa?', 'Hapana. Pesara inamlipa msambazaji wako moja kwa moja, kwa hivyo pesa haipiti mikononi mwako. Hilo ndilo linaloifanya iwe mauzo ya bidhaa, si mkopo.'] },
      { id: 'plans', en: ['How long can I take to pay?', '2 weeks (10% markup) or 4 weeks (12%). After three orders paid on time you can also choose 3 months (24%). The shorter the plan, the lower the price.'],
        sw: ['Naweza kulipa kwa muda gani?', 'Wiki 2 (faida 10%) au wiki 4 (12%). Ukilipa oda tatu kwa wakati, unaweza pia kuchagua miezi 3 (24%). Muda mfupi, bei ndogo.'] },
      { id: 'limit', en: ['How much stock can I get?', 'Your first order is up to KSh 5,000. After one order paid off you can take up to KSh 15,000, after two KSh 30,000, and after four KSh 50,000. Your savings and your daily sales also count. Your limit shows in the app.'],
        sw: ['Ninaweza kupata bidhaa za kiasi gani?', 'Oda yako ya kwanza ni hadi KSh 5,000. Ukimaliza kulipa oda moja unaweza kuchukua hadi KSh 15,000, baada ya mbili KSh 30,000, na baada ya nne KSh 50,000. Akiba yako na mauzo yako ya kila siku pia yanahesabiwa. Kikomo chako kinaonekana kwenye programu.'] },
      { id: 'upfront', en: ['What do I pay on the day?', 'Your share of the stock (15% of its value) and a processing fee, plus the KSh 600 registration on your first order. For KSh 15,000 of stock that is KSh 2,250 plus a KSh 1,000 fee.'],
        sw: ['Ninalipa nini siku ya oda?', 'Sehemu yako ya bidhaa (15% ya thamani yake) na ada ya huduma, pamoja na usajili wa KSh 600 kwenye oda ya kwanza. Kwa bidhaa za KSh 15,000 ni KSh 2,250 pamoja na ada ya KSh 1,000.'] },
      { id: 'fee', en: ['Why is there a processing fee?', 'It covers the real work: checking your business, the paperwork, a field visit and running your payments. It is paid on the day and never taken out of your stock. It is KSh 500 for KSh 5,000, KSh 1,000 for KSh 10,000 to 15,000, KSh 2,000 for KSh 20,000 to 30,000 and KSh 3,000 for up to KSh 50,000.'],
        sw: ['Kwa nini kuna ada ya huduma?', 'Inalipia kazi halisi: kukagua biashara yako, makaratasi, ziara ya afisa na kusimamia malipo yako. Inalipwa siku ya oda na haikatwi kwenye bidhaa zako. Ni KSh 500 kwa KSh 5,000, KSh 1,000 kwa KSh 10,000 hadi 15,000, KSh 2,000 kwa KSh 20,000 hadi 30,000 na KSh 3,000 hadi KSh 50,000.'] },
      { id: 'sign', en: ['How do I sign?', 'You get an SMS with a link and a code. Read the price and the dates, then enter the code to sign. Nothing is bought until you sign, and you keep a copy in the app.'],
        sw: ['Ninasainije?', 'Unapokea SMS yenye kiungo na nambari. Soma bei na tarehe, kisha weka nambari ili kusaini. Hakuna kinachonunuliwa hadi usaini, na nakala inabaki kwenye programu.'] },
      { id: 'guarantor', en: ['Who can be my guarantor?', 'Someone who knows you and your business, such as your chama treasurer or a family member. They sign from an SMS link too. Your officer will call them before your order is approved.'],
        sw: ['Nani anaweza kuwa mdhamini wangu?', 'Mtu anayekujua wewe na biashara yako, kama mweka hazina wa chama chako au mtu wa familia. Naye husaini kupitia kiungo cha SMS. Afisa wako atampigia simu kabla oda yako haijakubaliwa.'] },
      { id: 'cancel', en: ['Can I cancel an order?', 'Yes, before Pesara pays your wholesaler. Tell your officer or call Pesara. Your stock share is paid back. The processing fee is kept if you change your mind, and registration is not refunded.'],
        sw: ['Naweza kughairi oda?', 'Ndiyo, kabla Pesara haijamlipa msambazaji wako. Mwambie afisa wako au piga simu Pesara. Sehemu yako ya bidhaa inarudishwa. Ada ya huduma haitarudishwa ukibadilisha nia, na usajili haurudishwi.'] },
      { id: 'products', en: ['What else can Pesara buy for me?', 'Besides Duka Stock: Asset Finance for equipment, Boda Finance for a boda or e-boda, and School Fees paid straight to the school. Chama members with 3 months of savings can get Qard Hasan, repaid with no profit. Ask your officer.'],
        sw: ['Pesara inaweza kuninunulia nini kingine?', 'Mbali na Duka Stock: Asset Finance kwa vifaa, Boda Finance kwa boda au e-boda, na Karo ya Shule inayolipwa moja kwa moja shuleni. Wanachama wa chama wenye akiba ya miezi 3 wanaweza kupata Qard Hasan, inayolipwa bila faida. Uliza afisa wako.'] },
    ],
  },
  {
    id: 'pay', en: 'Paying', sw: 'Kulipa', items: [
      { id: 'where', en: ['Where do I send money?', 'M-Pesa Paybill 522533, account 8170860. The name shows as PESARA LIMITED. In the app, tap Pay and confirm with your M-Pesa PIN. Never send Pesara money to anyone\'s own phone number.'],
        sw: ['Ninatuma pesa wapi?', 'M-Pesa Paybill 522533, akaunti 8170860. Jina linaonyesha PESARA LIMITED. Kwenye programu, bonyeza Lipa na uthibitishe kwa PIN yako ya M-Pesa. Usitume pesa za Pesara kwa nambari ya simu ya mtu yeyote.'] },
      { id: 'when', en: ['When are payments due?', 'Every 7 days from the day Pesara pays your wholesaler. We remind you by SMS the day before and on the day.'],
        sw: ['Malipo yanatakiwa lini?', 'Kila siku 7 kuanzia siku Pesara inapomlipa msambazaji wako. Tunakukumbusha kwa SMS siku moja kabla na siku yenyewe.'] },
      { id: 'receipt', en: ['How do I know you got my payment?', 'You get an SMS receipt, and the payment shows under Activity in the app. If it is not there by the next day, call 0757 241 992 with your M-Pesa code.'],
        sw: ['Nitajuaje mmepokea malipo yangu?', 'Unapokea risiti ya SMS, na malipo yanaonekana chini ya Shughuli kwenye programu. Kama hayaonekani kufikia kesho yake, piga 0757 241 992 ukiwa na nambari ya M-Pesa.'] },
      { id: 'early', en: ['Can I pay more, or pay early?', 'Yes. Pay any amount any time, up to what is left. Paying off early also opens your next, bigger order sooner.'],
        sw: ['Naweza kulipa zaidi au mapema?', 'Ndiyo. Lipa kiasi chochote wakati wowote, hadi kilichobaki. Ukimaliza mapema, oda yako inayofuata iliyo kubwa zaidi inafunguka haraka.'] },
      { id: 'late', en: ['What happens if I pay late?', 'If you cannot pay, tell your officer and agree a new date. Hardship is never charged. Like other Shariah-compliant financiers, if a client who can pay keeps delaying, they give KSh 50 for each week late to charity. Pesara keeps none of it. Late payments also slow down how fast your limit grows.'],
        sw: ['Nini kinatokea nikichelewa kulipa?', 'Kama huwezi kulipa, mwambie afisa wako mkubaliane tarehe mpya. Shida halisi haitozwi kamwe. Kama ilivyo kwa taasisi nyingine za fedha za Kiislamu, mteja anayeweza kulipa lakini anaendelea kuchelewa hutoa KSh 50 kwa kila wiki ya kuchelewa kama sadaka. Pesara haichukui chochote. Kuchelewa pia kunapunguza kasi ya kikomo chako kuongezeka.'] },
    ],
  },
  {
    id: 'savings', en: 'Savings', sw: 'Akiba', items: [
      { id: 'save', en: ['Can I save with Pesara?', 'Yes, if you want to. Add savings through your officer or with your payments. Your savings help you qualify for bigger orders.'],
        sw: ['Naweza kuweka akiba Pesara?', 'Ndiyo, ukitaka. Weka akiba kupitia afisa wako au pamoja na malipo yako. Akiba yako inakusaidia kupata oda kubwa zaidi.'] },
      { id: 'withdraw', en: ['How do I take my savings out?', 'On the home screen, tap your Savings, then Withdraw. It is sent to your M-Pesa and you get an SMS when it goes.'],
        sw: ['Ninatoaje akiba yangu?', 'Kwenye skrini ya mwanzo, bonyeza Akiba, kisha Ondoa. Inatumwa kwa M-Pesa yako na unapata SMS ikitumwa.'] },
    ],
  },
  {
    id: 'account', en: 'Your account', sw: 'Akaunti yako', items: [
      { id: 'pin', en: ['I forgot my PIN', 'On the lock screen tap Forgot PIN? Sign in again with the SMS code, then set a new PIN.'],
        sw: ['Nimesahau PIN yangu', 'Kwenye skrini ya kufunga bonyeza Umesahau PIN? Ingia tena kwa nambari ya SMS, kisha weka PIN mpya.'] },
      { id: 'phone', en: ['I changed my phone number', 'Call 0757 241 992 or tell your officer. We check it is you before we move your account to the new number.'],
        sw: ['Nimebadilisha nambari ya simu', 'Piga 0757 241 992 au mwambie afisa wako. Tunathibitisha ni wewe kabla ya kuhamisha akaunti yako kwa nambari mpya.'] },
      { id: 'data', en: ['Is my data safe?', 'We collect only what we need, keep it encrypted and never sell it. Your ID photos are seen only by the staff who check them.'],
        sw: ['Je, taarifa zangu ziko salama?', 'Tunakusanya tu tunachohitaji, tunakihifadhi kwa usalama na hatukiuzi kamwe. Picha za kitambulisho chako zinaonwa tu na wafanyakazi wanaozikagua.'] },
      { id: 'help', en: ['How do I reach Pesara?', 'Call or WhatsApp 0757 241 992, or use Help in the app. We call back the same working day.'],
        sw: ['Ninawasilianaje na Pesara?', 'Piga simu au WhatsApp 0757 241 992, au tumia Msaada kwenye programu. Tunakupigia siku hiyo hiyo ya kazi.'] },
    ],
  },
  {
    id: 'team', en: 'For the team', sw: 'Kwa wafanyakazi', staff: true, items: [
      { id: 'word', en: ['What do I call it: a loan?', 'Never. Say "order" or "stock order". Pesara sells goods at a fixed price; it does not lend money.'],
        sw: ['Niite nini: mkopo?', 'Kamwe. Sema "oda" au "oda ya bidhaa". Pesara inauza bidhaa kwa bei isiyobadilika; haikopeshi pesa.'] },
      { id: 'first', en: ['What must a new client pay on the first day?', 'The KSh 600 registration, their 15% share and the processing fee. The KSh 200 monthly fee can be that day or any day in the month. First orders are up to KSh 5,000.'],
        sw: ['Mteja mpya alipe nini siku ya kwanza?', 'Usajili wa KSh 600, sehemu yake ya 15% na ada ya huduma. Ada ya mwezi ya KSh 200 inaweza kuwa siku hiyo au siku yoyote ya mwezi. Oda za kwanza ni hadi KSh 5,000.'] },
      { id: 'payout', en: ['When can Pesara pay the wholesaler?', 'Only after finance approves, the upfront is in, and the client has signed. If they have not signed, use Sign now with the client or send the link again.'],
        sw: ['Pesara inaweza kumlipa msambazaji lini?', 'Baada tu ya fedha kukubali, malipo ya mwanzo kuingia, na mteja kusaini. Kama hajasaini, tumia Saini sasa pamoja na mteja au tuma kiungo tena.'] },
      { id: 'late', en: ['A client is late. What do I do?', 'Call the same day and visit if you can. Agree a date and save it as a promise in the app. Never charge anything yourself or take goods. If they can pay but keep breaking promises, tell your Head of Operations: finance may apply the KSh 50 a week that goes to charity.'],
        sw: ['Mteja amechelewa. Nifanye nini?', 'Piga simu siku hiyo hiyo na mtembelee ukiweza. Kubalianeni tarehe na uihifadhi kama ahadi kwenye programu. Usitoze chochote wewe mwenyewe wala kuchukua bidhaa. Akiweza kulipa lakini anaendelea kuvunja ahadi, mwambie Mkuu wa Operesheni: fedha wanaweza kuweka KSh 50 kwa wiki zinazokwenda kwa sadaka.'] },
      { id: 'cash', en: ['A client gave me money. What now?', 'Pay it to Paybill 522533, account 8170860, the same day. Then record who paid what under Send collections with the M-Pesa code. Never keep client money overnight.'],
        sw: ['Mteja amenipa pesa. Sasa?', 'Ilipe kwa Paybill 522533, akaunti 8170860, siku hiyo hiyo. Kisha rekodi nani amelipa nini chini ya Tuma makusanyo pamoja na nambari ya M-Pesa. Usilale na pesa za mteja.'] },
      { id: 'guarantor', en: ['Do I call the guarantor?', 'Yes, before the order goes to finance. Confirm they know the client and agree to stand for them.'],
        sw: ['Nimpigie mdhamini?', 'Ndiyo, kabla oda haijaenda kwa fedha. Thibitisha anamjua mteja na anakubali kumdhamini.'] },
      { id: 'sales', en: ['Why does the app ask for sales a day?', 'It sets how much the client can take each week. A rough figure is fine. Ask what they sell on a normal day.'],
        sw: ['Kwa nini programu inauliza mauzo ya siku?', 'Yanaweka kiasi mteja anachoweza kuchukua kila wiki. Kadirio linatosha. Uliza anauza kiasi gani siku ya kawaida.'] },
    ],
  },
];
