import sys
sys.exit("RETIRED (3 Dec 2026): web/*.html is now edited directly and is newer than this generator. Running it would undo the products page, photos, calculator and design. Edit web/ instead.")  # RETIRED
"""Kiswahili pages for pesara.ke (built into web/sw/ by tools/site.py).

Plain, everyday Kenyan Kiswahili. Pages not translated here link to their English version.
"""

APP = "https://app.pesara.ke"

NAV = {
    "index.html": "Nyumbani",
    "how-it-works.html": "Inavyofanya kazi",
    "shariah.html": "Shariah",
    "fees.html": "Ada",
    "zakat.html": "Zakat",
    "about.html": "Kuhusu",
    "contact.html": "Wasiliana",
}

UI = {
    "Skip to content": "Ruka hadi maudhui",
    "Menu": "Menyu",
    "Open the app": "Fungua app",
    "switch": "English",
}

FOOT = """</main>
<footer>
  <div class="wrap">
    <div class="cols">
      <div>
        <a class="brand" href="/sw/" style="margin-bottom:14px"><img src="/logo.svg" alt="">PESARA</a>
        <p>Ufadhili wa biashara unaofuata Shariah kwa biashara ndogo na vikundi vya akiba. Tunaanzia Kenya.</p>
      </div>
      <div>
        <h4>Huduma</h4>
        <a href="/sw/how-it-works#duka">Bidhaa za Duka (Murabaha)</a>
        <a href="/sw/how-it-works#savings">Chama</a>
        <a href="/sw/how-it-works#qard">Qard Hasan</a>
        <a href="/zakat">Kikokotoo cha Zakat</a>
      </div>
      <div>
        <h4>Uaminifu</h4>
        <a href="/shariah">Usimamizi wa Shariah</a>
        <a href="/sw/fees">Ada na bei</a>
        <a href="/privacy">Faragha</a>
        <a href="/sw/faq">Maswali</a>
      </div>
      <div>
        <h4>Kampuni</h4>
        <a href="/about">Kuhusu Pesara</a>
        <a href="/contact">Wasiliana nasi</a>
        <a href="{app}">Fungua app</a>
        <button class="theme-btn" type="button">Mwonekano: Otomatiki</button>
      </div>
    </div>
    <p class="disclosure">Pesara Limited ni kampuni binafsi iliyosajiliwa Kenya. Huduma zinatolewa kulingana na sifa na idhini.
    Ada na masharti yaliyoonyeshwa ni mapendekezo na yatakuwa ya mwisho yakiidhinishwa na Bodi yetu ya Usimamizi wa Shariah.
    Pesara haitozi riba wala faini ya kuchelewa kulipa. Mifano ni ya kuelezea tu.</p>
    <div class="base">
      <span>© <span class="yr"></span> Pesara Limited · Nairobi, Kenya</span>
      <span><a href="/privacy">Faragha</a></span>
    </div>
  </div>
</footer>
<script src="/site.js"></script>
</body>
</html>
""".replace("{app}", APP)

GET_APP = """
<section class="cta-band">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Anza</div>
      <h2>Fungua Pesara kwenye simu yako</h2>
      <p class="muted">Pesara inafanya kazi kwenye kivinjari cha simu yako na inawekwa kama app. Huhitaji kupakua kutoka duka la app. Uanachama ni kwa mwaliko: afisa wa Pesara anakusajili kwanza, kisha unaingia kwa nambari yako ya simu na nambari tunayokutumia kwa SMS.</p>
      <div class="actions"><a class="btn" href="{app}">Fungua app.pesara.ke</a><a class="btn ghost" href="/contact">Ongea nasi</a></div>
    </div>
    <ol class="flow">
      <li>Fungua <b>app.pesara.ke</b> kwenye Chrome au Safari.</li>
      <li>Bonyeza <b>Add to Home screen</b> kuiweka.</li>
      <li>Afisa wa Pesara anakusajili, kisha unaingia kwa nambari yako ya simu.</li>
      <li>Lipa usajili wa KSh 600 mara moja tu na wewe ni mwanachama.</li>
    </ol>
  </div>
</section>
""".replace("{app}", APP)

PAGES = {}

PAGES["index.html"] = ("Pesara | Ufadhili wa biashara unaofuata Shariah",
"Pesara inawasaidia wenye maduka, wafanyabiashara na vikundi vya akiba kujaza bidhaa kwa bei isiyobadilika na bila riba. Lipa kwa M-Pesa. Tunaanzia Kenya.",
"""
<div class="hero">
  <div class="wrap">
    <div>
      <div class="eyebrow">Fedha za Kiislamu kwa biashara ya kila siku</div>
      <h1>Bidhaa za duka lako. Bei moja. Bila riba.</h1>
      <p class="lead">Pesara inanunua bidhaa ambazo biashara yako inahitaji na kukuuzia kwa bei iliyowekwa siku ya kwanza. Lipa kila wiki kwa M-Pesa. Bei haiongezeki, hata ukichelewa kulipa.</p>
      <div class="actions">
        <a class="btn" href="{app}">Fungua app</a>
        <a class="btn ghost" href="/sw/how-it-works">Ona inavyofanya kazi</a>
      </div>
      <div class="trust">
        <span>Bila riba</span><span>Inategemea bidhaa halisi</span><span>Bei inawekwa mwanzoni</span><span>Hakuna faini</span><span>Malipo kwa M-Pesa</span>
      </div>
    </div>
    <div class="passbook" aria-label="Mfano: mpango wa Bidhaa za Duka kwenye Kitabu cha Pesara">
      <div class="head"><b>Kitabu cha Pesara</b><span>Mary W. · Bidhaa za Duka, siku 30</span></div>
      <div class="line"><span class="d">2 Des</span><span>Msambazaji amelipwa bidhaa</span><b>KSh 20,000</b></div>
      <div class="line"><span class="d">2 Des</span><span>Amana na ada ya huduma</span><b>KSh 4,500</b></div>
      <div class="line"><span class="d">9 Des</span><span>Malipo ya kwanza ya wiki</span><b>KSh 4,760</b></div>
      <div class="line"><span class="d">16 Des</span><span>Malipo ya pili ya wiki</span><b>KSh 4,760</b></div>
      <div class="line"><span class="d">23 Des</span><span>Umechelewa? Hakuna ada ya ziada</span><b>KSh 0</b></div>
      <div class="total"><span>Bei yake, iliyowekwa siku ya kwanza</span><b>KSh 19,040</b></div>
      <div class="stamp" aria-hidden="true"><span>BEI<em>imewekwa</em>2 DES 2026</span></div>
    </div>
  </div>
</div>

<div class="band">
  <div class="wrap stats">
    <div><b>7.6m</b><span>Wakenya wazima wanaweka akiba kwenye vikundi<sup><a href="#src1">1</a></sup></span></div>
    <div><b>0%</b><span>riba kwenye kila huduma ya Pesara</span></div>
    <div><b>KSh 0</b><span>ada ya kuchelewa kulipa</span></div>
    <div><b>100%</b><span>ya bidhaa inalipwa moja kwa moja kwa msambazaji</span></div>
  </div>
</div>

<section>
  <div class="wrap">
    <div class="eyebrow">Pesara ni ya nani</div>
    <h2>Kwa biashara zinazofanya Afrika iendelee</h2>
    <p class="muted" style="max-width:42em">Maduka madogo, vibanda sokoni, boda boda na vikundi vya akiba vinazungusha sehemu kubwa ya pesa Afrika Mashariki, lakini wengi hawapati ufadhili wa haki bila riba. Pesara inaanza nao.</p>
    <div class="grid4" style="margin-top:32px">
      <div class="card"><h3>Wenye maduka</h3><p class="muted">Maduka ya mtaani yanayojaza unga, sukari, mafuta ya kupikia na bidhaa za nyumbani.</p></div>
      <div class="card"><h3>Wafanyabiashara sokoni</h3><p class="muted">Wenye vibanda wanaouza mboga, nguo na bidhaa za kila siku sokoni.</p></div>
      <div class="card"><h3>Waendeshaji</h3><p class="muted">Waendeshaji wa boda boda na tuk-tuk wanaojenga rekodi ya kulipa kwa wakati.</p></div>
      <div class="card"><h3>Vikundi vya akiba</h3><p class="muted">Wanachama wa <i>chama</i>, vikundi vya akiba ambavyo mamilioni ya Wakenya tayari wanaviamini.</p></div>
    </div>
  </div>
</section>

<section class="dark">
  <div class="wrap">
    <div class="eyebrow">Huduma</div>
    <h2>Huduma tatu, kila moja kwa mkataba wa Kiislamu unaotambulika</h2>
    <div class="grid3" style="margin-top:32px">
      <div class="card">
        <span class="tag">Murabaha</span>
        <h3>Bidhaa za Duka</h3>
        <ul>
          <li>Tuambie bidhaa unazohitaji na nani anazisambaza</li>
          <li>Pesara inazinunua, kisha inakuuzia kwa bei isiyobadilika</li>
          <li>Lipa kila wiki kwa siku 14 au 30</li>
        </ul>
        <a class="more" href="/sw/how-it-works#duka">Bidhaa za Duka zinavyofanya kazi</a>
      </div>
      <div class="card">
        <span class="tag">Chama</span>
        <h3>Imejengwa kuzunguka chama chako</h3>
        <ul>
          <li>Akiba yako inabaki na chama chako. Pesara haizihifadhi kamwe</li>
          <li>Mweka hazina anathibitisha akiba yako na chama chako kinakusimamia</li>
          <li>Lipa kwa wakati na kiasi cha bidhaa unachoweza kuagiza kinaongezeka</li>
        </ul>
        <a class="more" href="/sw/how-it-works#savings">Inavyofanya kazi na chama</a>
      </div>
      <div class="card">
        <span class="tag">Qard Hasan</span>
        <h3>Msaada bila riba</h3>
        <ul>
          <li>Kwa wanachama walioweka akiba miezi 3</li>
          <li>Rudisha kiasi ulichopokea tu</li>
          <li>Malipo 12 madogo ya kila wiki</li>
        </ul>
        <a class="more" href="/sw/how-it-works#qard">Qard Hasan inavyofanya kazi</a>
      </div>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="eyebrow">Misingi yetu</div>
    <h2>Haki kwa muundo, si kwa ahadi</h2>
    <div class="grid4" style="margin-top:32px">
      <div class="card"><h3>Hakuna riba</h3><p class="muted">Hatutozi riba kamwe. Tunapata faida iliyowekwa wazi kwa bidhaa halisi tunazonunua na kuuza.</p></div>
      <div class="card"><h3>Hakuna gharar</h3><p class="muted">Unaona bei yote, kila ada na kila malipo kabla ya kukubali. Hakuna kilichofichwa.</p></div>
      <div class="card"><h3>Bidhaa halisi</h3><p class="muted">Kila mpango wa Bidhaa za Duka unategemea bidhaa zinazofika kwenye biashara halisi. Tunamlipa msambazaji moja kwa moja.</p></div>
      <div class="card"><h3>Hakuna faini</h3><p class="muted">Ukichelewa, tunaongea na kukubaliana mpango mpya. Hatuongezi ada ya kuchelewa kamwe.</p></div>
    </div>
    <div class="actions"><a class="btn ghost" href="/shariah">Soma usimamizi wetu wa Shariah</a><a class="btn ghost" href="/sw/fees">Ona kila ada</a></div>
  </div>
</section>

<section class="light">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Pesa zako zinaenda wapi</div>
      <h2>Malipo yanaenda kwa akaunti ya benki ya Pesara. Kamwe si kwa mtu.</h2>
      <p class="muted">Wanachama wanalipa kwa M-Pesa kwenye akaunti ya Pesara Limited katika benki ya KCB. Maafisa hawapokei pesa kwa nambari zao kamwe. Kila malipo yanalinganishwa na nambari yake ya M-Pesa na kukaguliwa kabla ya kurekodiwa.</p>
      <p><strong>Lipa kwa: M-Pesa Paybill 522522, Akaunti 1358798931 (Pesara Limited, KCB).</strong></p>
    </div>
    <div class="card">
      <h3>Imejengwa kwa viwango vya benki</h3>
      <ul>
        <li>Vitabu vya hesabu vya pande mbili: kila shilingi inarekodiwa mara moja, pande zote</li>
        <li>Historia ya kudumu isiyoweza kubadilishwa wala kufutwa</li>
        <li>Taarifa binafsi zinalindwa kwa usimbaji fiche na haziuzwi kamwe</li>
        <li>Kila mwanachama anaona malipo na salio lake kwenye app</li>
      </ul>
    </div>
  </div>
</section>
""".replace("{app}", APP) + GET_APP + """
<div class="wrap sources"><p id="src1">1. FinAccess Household Survey 2019 (Benki Kuu ya Kenya, KNBS na FSD Kenya), kama ilivyoripotiwa na <a href="https://cenfri.org/articles/savings-groups-exploring-the-collective-individualism-of-kenyan-womens-financial-lives/">Cenfri</a>.</p></div>
""")

PAGES["how-it-works.html"] = ("Pesara inavyofanya kazi | Murabaha, chama na Qard Hasan",
"Jinsi Bidhaa za Duka (Murabaha), chama na Qard Hasan za Pesara zinavyofanya kazi, hatua kwa hatua, na mifano kwa shilingi.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Inavyofanya kazi</div>
    <h1>Huduma rahisi, zimeelezwa kikamilifu</h1>
    <p class="lead">Kila huduma ya Pesara inatumia mkataba ambao fedha za Kiislamu zimetumia kwa karne nyingi. Hivi ndivyo kila moja inavyofanya kazi, kwa nambari halisi.</p>
  </div>
</div>

<section id="join">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Kuwa mwanachama</div>
      <h2>Kujiunga ni kwa mwaliko, kupitia afisa wa Pesara</h2>
      <p class="muted">Wanachama wa Pesara hujiunga kupitia afisa wa Pesara anayekutana nawe na kukusajili. Kama afisa bado hajafika eneo lako, acha maelezo yako kwenye ukurasa wa mawasiliano na tutakutafuta.</p>
    </div>
    <ol class="flow">
      <li><b>Thibitisha simu yako.</b> Tunakutumia nambari kwa SMS, kisha unaweka PIN ya tarakimu 4.</li>
      <li><b>Thibitisha wewe ni nani.</b> Weka taarifa za kitambulisho na picha, na utueleze kuhusu biashara au kazi yako.</li>
      <li><b>Lipa usajili.</b> KSh 600 mara moja kwa M-Pesa. Ongeza KSh 100 kama unataka Kitabu cha akiba. Kisha uanachama ni KSh 200 kwa mwezi.</li>
      <li><b>Pata nambari ya uanachama.</b> Tukishakagua taarifa zako unaweza kuagiza bidhaa na kujiunga na kikundi.</li>
    </ol>
  </div>
</section>

<section id="duka" class="light">
  <div class="wrap">
    <div class="eyebrow">Bidhaa za Duka · Murabaha</div>
    <h2>Tunanunua bidhaa zako, kisha tunakuuzia kwa bei isiyobadilika</h2>
    <p class="muted" style="max-width:46em">Murabaha ni mauzo ya gharama pamoja na faida. Pesara inanunua bidhaa kutoka kwa msambazaji wako, hivyo tunazimiliki kwanza. Kisha tunakuuzia kwa gharama pamoja na faida tunayokueleza mwanzoni. Bei inawekwa siku unayokubali na haiongezeki, hata ukichelewa kulipa.</p>
    <div class="grid2" style="margin-top:32px">
      <div>
        <ol class="flow">
          <li>Kwenye app, orodhesha bidhaa unazohitaji na msambazaji wako.</li>
          <li>Tunakutumia ofa: bei, amana, ada ya huduma na kila malipo ya wiki.</li>
          <li>Unakubali na kulipa amana ya 15% na ada ya huduma kwa M-Pesa.</li>
          <li>Pesara inamlipa msambazaji wako moja kwa moja. Bidhaa ni zetu, kisha zako.</li>
          <li>Msambazaji analeta bidhaa na unathibitisha kwenye app.</li>
          <li>Unalipa kila wiki: malipo ya kwanza siku 7 baada ya Pesara kumlipa msambazaji, kisha kila siku 7.</li>
        </ol>
        <p class="note small" style="margin-top:24px">Unaweza kupata bidhaa za hadi mara 5 ya akiba yako ya chama, kuanzia KSh 5,000 na kuongezeka unapolipa kwa wakati. Chama chako kinakusimamia. Huna chama? Tunaangalia mapato ya biashara yako na unataja mdhamini.</p>
      </div>
      <div class="card">
        <h3>Mfano: Mary anajaza duka kwa siku 30</h3>
        <div class="table-wrap"><table class="table">
          <tr><td>Bidhaa kutoka kwa msambazaji wake</td><td class="num">KSh 20,000</td></tr>
          <tr><td>Amana (15%), inalipwa mwanzoni</td><td class="num">KSh 3,000</td></tr>
          <tr><td>Ada ya huduma, inalipwa mwanzoni</td><td class="num">KSh 1,500</td></tr>
          <tr><td>Kiasi Pesara inafadhili</td><td class="num">KSh 17,000</td></tr>
          <tr><td>Faida (12% kwa siku 30)</td><td class="num">KSh 2,040</td></tr>
          <tr class="total"><td>Mary analipa baada ya kupokea</td><td class="num">KSh 19,040</td></tr>
          <tr><td>Malipo 4 ya wiki, kila siku 7</td><td class="num">KSh 4,760</td></tr>
        </table></div>
        <p class="muted small" style="margin-top:12px">Ukichagua siku 14 badala yake, faida ni 10%, inalipwa kwa malipo 2 ya wiki.</p>
      </div>
    </div>
  </div>
</section>

<section id="savings">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Chama</div>
      <h2>Akiba yako inabaki na chama chako</h2>
      <p class="muted">Pesara ni kampuni ya ufadhili wa biashara. Hatupokei wala kuhifadhi akiba. Endelea kuweka akiba na chama chako, au benki au SACCO yenye leseni. Mweka hazina anathibitisha kiasi ulichoweka, na hicho, pamoja na rekodi yako ya kulipa kwa wakati, kinaamua kiasi cha bidhaa unachoweza kupata.</p>
    </div>
    <div class="card">
      <ul>
        <li>Chama chako kinahifadhi akiba yako, kama kawaida</li>
        <li>Mweka hazina anathibitisha kiasi cha akiba na anapata SMS kila kinaporekodiwa</li>
        <li>Chama chako kinasimamia Bidhaa zako za Duka</li>
        <li>Kitabu cha kikundi kwa chama kinachotaka rekodi iliyochapishwa</li>
        <li>Kila oda inayolipwa kwa wakati inaongeza kikomo chako kinachofuata</li>
      </ul>
    </div>
  </div>
</section>

<section id="qard" class="light">
  <div class="wrap">
    <div class="eyebrow">Qard Hasan</div>
    <h2>Msaada bila riba kwa wanachama wanaoweka akiba</h2>
    <p class="muted" style="max-width:46em">Qard Hasan ni mkopo wa wema. Unarudisha kiasi ulichopokea tu, bila ziada. Ni kwa wanachama walioweka akiba kwa angalau miezi 3.</p>
    <div class="grid2" style="margin-top:32px">
      <div>
        <ol class="flow">
          <li>Onyesha miezi 3 ya akiba na chama chako, iliyothibitishwa na mweka hazina.</li>
          <li>Taja wadhamini wawili: mweka hazina wa chama chako na mtu wa nyumbani kwako.</li>
          <li>Lipa ada moja ya huduma mwanzoni. Ni ile ile kwa kila kiasi.</li>
          <li>Pokea pesa na uzirudishe kwa malipo 12 ya kila wiki.</li>
        </ol>
        <p class="note small" style="margin-top:24px">Unaweza kuomba hadi mara 5 ya akiba yako ya chama, kama ilivyothibitishwa na mweka hazina. Akiba ya KSh 4,000 inakustahilisha hadi KSh 20,000.</p>
      </div>
      <div class="card">
        <h3>Mfano: KSh 20,000 kwa wiki 12</h3>
        <div class="table-wrap"><table class="table">
          <tr><td>Kiasi kilichopokelewa</td><td class="num">KSh 20,000</td></tr>
          <tr><td>Riba au faida</td><td class="num">KSh 0</td></tr>
          <tr><td>Ada ya huduma, inalipwa mwanzoni</td><td class="num">KSh 1,000</td></tr>
          <tr class="total"><td>Jumla inayorudishwa</td><td class="num">KSh 20,000</td></tr>
          <tr><td>Malipo 12 ya wiki</td><td class="num">takriban KSh 1,667</td></tr>
        </table></div>
        <p class="muted small" style="margin-top:12px">Ada inalipia gharama halisi ya kuandaa na kuendesha malipo yako. Haiongezeki na kiasi.</p>
      </div>
    </div>
  </div>
</section>
""" + GET_APP)

PAGES["fees.html"] = ("Ada na bei | Pesara",
"Kila ada ya Pesara mahali pamoja: usajili, ada ya kila mwezi, faida ya Bidhaa za Duka na ada za huduma, na ada ya Qard Hasan. Hakuna riba wala faini.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Ada na bei</div>
    <h1>Kila gharama, mahali pamoja</h1>
    <p class="lead">Hakuna ada nyingine. Chochote unacholipa kinaonekana kwenye app kabla ya kukubali. Viwango vyote ni kwa shilingi za Kenya (KSh).</p>
    <p class="note small">Bei zinazopendekezwa, zitakuwa za mwisho zikiidhinishwa na Bodi yetu ya Usimamizi wa Shariah.</p>
  </div>
</div>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Kujiunga</div>
      <h2>Kujiunga na uanachama</h2>
      <p class="muted">Usajili unalipwa mara moja unapojiunga, kwa M-Pesa, na haurudishwi. Kitabu cha akiba ni kwa wanaokitaka tu, na Kitabu cha kikundi ni kwa chama tu.</p>
      <p class="muted">Kila mwanachama, pamoja na kila mwanachama wa chama, analipa KSh 200 kwa mwezi kuanzia mwezi aliojiunga. Inalipia akaunti yako, kumbukumbu, risiti za SMS na ziara za afisa. Miezi isiyolipwa inajumlishwa tu. Hatuongezi faini kamwe, na ni sawa kwa kila mwanachama bila kujali deni lake. Isipolipwa baada ya tarehe 5, oda mpya ya Bidhaa za Duka inasubiri hadi ilipwe.</p>
    </div>
    <div class="card"><div class="table-wrap"><table class="table">
      <tr><td>Usajili (kila mwanachama, mara moja)</td><td class="num">KSh 600</td></tr>
      <tr><td>Kitabu cha akiba (si lazima, mara moja)</td><td class="num">KSh 100</td></tr>
      <tr><td>Kitabu cha kikundi (chama tu, mara moja)</td><td class="num">KSh 200</td></tr>
      <tr><td>Ada ya kila mwezi (kila mwanachama)</td><td class="num">KSh 200 / mwezi</td></tr>
    </table></div></div>
  </div>
</section>

<section class="light">
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Bidhaa za Duka</div>
      <h2>Faida na ada ya huduma</h2>
      <p class="muted">Faida ni mapato yetu kwenye mauzo. Inawekwa siku ya kwanza na iko ndani ya malipo yako ya wiki. Ada ya huduma inalipia kazi: ukaguzi wa CRB, makaratasi, ziara ya afisa na kuendesha malipo yako. Inalipwa mwanzoni pamoja na amana yako ya 15%, kabla hatujamlipa msambazaji, na haikatwi kamwe kutoka kwenye bidhaa zako.</p>
      <div class="table-wrap" style="margin-top:24px"><table class="table">
        <tr><th>Mpango</th><th class="num">Faida</th><th class="num">Malipo</th></tr>
        <tr><td>Siku 14</td><td class="num">10%</td><td class="num">2 ya wiki</td></tr>
        <tr><td>Siku 30</td><td class="num">12%</td><td class="num">4 ya wiki</td></tr>
      </table></div>
      <p class="muted small" style="margin-top:12px">Faida inahesabiwa kwa kiasi tunachofadhili: gharama ya bidhaa toa amana yako. Mfano: bidhaa za KSh 15,000 kwa siku 30 ni amana ya KSh 2,250 na ada ya KSh 1,000 leo, kisha malipo 4 ya wiki ya KSh 3,570.</p>
      <p class="muted small">Wanachama wenye rekodi safi wanaweza kuagiza papo hapo na afisa (Duka Stock Express): hadi mara 5 ya akiba yao ya chama, KSh 5,000 kwa oda ya kwanza, hadi KSh 50,000 oda zinavyolipwa.</p>
    </div>
    <div class="card">
      <h3>Ada ya huduma kulingana na kiasi kinachofadhiliwa</h3>
      <div class="table-wrap"><table class="table">
        <tr><th>Kiasi kinachofadhiliwa</th><th class="num">Ada</th></tr>
        <tr><td>Hadi KSh 5,000</td><td class="num">KSh 500</td></tr>
        <tr><td>KSh 5,001 – 15,000</td><td class="num">KSh 1,000</td></tr>
        <tr><td>KSh 15,001 – 20,000</td><td class="num">KSh 1,500</td></tr>
        <tr><td>KSh 20,001 – 30,000</td><td class="num">KSh 2,000</td></tr>
        <tr><td>KSh 30,001 – 50,000</td><td class="num">KSh 3,000</td></tr>
        <tr><td>KSh 50,001 – 70,000</td><td class="num">KSh 4,000</td></tr>
        <tr><td>KSh 70,001 na zaidi</td><td class="num">KSh 5,000</td></tr>
      </table></div>
      <p class="muted small" style="margin-top:12px">KSh 5,000 ndiyo kiwango cha juu kabisa utakacholipa.</p>
    </div>
  </div>
</section>

<section>
  <div class="wrap grid2">
    <div>
      <div class="eyebrow">Qard Hasan</div>
      <h2>Ada moja, kiasi chochote</h2>
      <p class="muted">Hakuna riba wala faida. Ada moja ya huduma ya KSh 1,000, inayolipwa mwanzoni. Ni ile ile iwe unapokea KSh 5,000 au KSh 50,000.</p>
    </div>
    <div class="card">
      <h3>Tusichotoza kamwe</h3>
      <ul>
        <li>Riba</li>
        <li>Faini ya kuchelewa kulipa</li>
        <li>Ada zinazokatwa kutoka unachopokea</li>
        <li>Ada ya kulipa mapema</li>
        <li>Ada za kila mwezi zinazopanda kulingana na deni lako</li>
      </ul>
    </div>
  </div>
</section>
""")

FAQ = [
    ("Je, Pesara ni halali?", "Tunaunda kila huduma kwa misingi ya Shariah na kuilinganisha na Kiwango cha Shariah cha AAOIFI. Bidhaa za Duka ni mauzo ya Murabaha ya bidhaa halisi, na Qard Hasan inarudishwa kwa kiasi kile kile. Bodi yetu huru ya Usimamizi wa Shariah inateuliwa, na maamuzi yake yatachapishwa. Ona <a href=\"/shariah\">usimamizi wa Shariah</a>."),
    ("Je, Pesara ni ya Waislamu tu?", "Hapana. Pesara iko wazi kwa kila mtu. Wanachama wengi wanataka tu bei za haki zisizobadilika, bila riba wala faini."),
    ("Faida ya Bidhaa za Duka ni tofauti vipi na riba?", "Riba inatozwa kwa pesa kadri muda unavyokwenda na inaongezeka ukichelewa. Faida yetu ni ya mauzo: tunanunua bidhaa kwanza, kisha tunakuuzia kwa bei iliyowekwa siku ya kwanza. Haibadiliki kamwe, chochote kitakachotokea."),
    ("Nikichelewa kulipa itakuwaje?", "Hatuongezi ada yoyote. Tutakupigia simu, tujue kilichotokea na tukubaliane mpango mpya wa malipo. Mdhamini wako anaweza pia kusaidia."),
    ("Ada ya kila mwezi ni nini?", "KSh 200 kwa mwezi kutoka kwa kila mwanachama, pamoja na kila mwanachama wa chama, kuanzia mwezi unaojiunga. Inalipia akaunti yako, kumbukumbu, risiti za SMS na ziara za afisa. Ni sawa kwa kila mtu na haiongezeki na deni lako. Ukikosa mwezi, inajumlishwa tu, bila faini."),
    ("Kwa nini nalipa ada ya huduma?", "Inalipia kazi halisi: ukaguzi wa mkopo, makaratasi, ziara ya afisa na kuendesha malipo yako. Inalipwa mwanzoni na haikatwi kamwe kutoka kwenye bidhaa au pesa zako."),
    ("Natuma pesa wapi?", "Kwa akaunti ya Pesara Limited katika benki ya KCB pekee, kwa M-Pesa. App inaonyesha hatua kamili. Usitume pesa za Pesara kwa nambari ya simu ya mtu kamwe."),
    ("Je, Pesara inahifadhi akiba yangu?", "Hapana. Pesara ni kampuni ya ufadhili wa biashara na haipokei wala kuhifadhi akiba. Weka akiba yako na chama chako au benki au SACCO yenye leseni. Kama uliweka akiba na Pesara zamani, tunakurudishia kwa M-Pesa."),
    ("Naweza kupata bidhaa za kiasi gani?", "Hadi mara 5 ya akiba yako ya chama, kama ilivyothibitishwa na mweka hazina. Waendeshaji na wafanyabiashara wasio na chama wanaweza kustahili kwa mapato ya biashara yao, pamoja na mdhamini, hadi nusu ya mapato ya mwezi mmoja. Oda yako ya kwanza inaweza kuwa hadi KSh 5,000, kisha KSh 15,000, KSh 30,000 na KSh 50,000 unavyolipa oda kwa wakati."),
    ("Nani anaweza kuwa mdhamini?", "Kwa Bidhaa za Duka, chama chako au mdhamini mwingine tunayekubaliana naye. Kwa Qard Hasan, mweka hazina wa chama chako na mtu wa nyumbani kwako."),
    ("Malipo yanadaiwa lini?", "Kila siku 7 kuanzia siku Pesara inapomlipa msambazaji wako, kwa M-Pesa. App inakukumbusha kwa SMS siku moja kabla na siku hiyo."),
    ("Mnamlipa nani kwa bidhaa zangu?", "Tunamlipa msambazaji wako moja kwa moja. Pesa hazipiti mikononi mwako, na msambazaji anajua bidhaa zinakuja."),
    ("Je, taarifa zangu ziko salama?", "Tunakusanya tunachohitaji tu, tunazihifadhi kwa usimbaji fiche na hatuziuzi kamwe. Soma <a href=\"/privacy\">taarifa yetu ya faragha</a>."),
    ("Pesara inafanya kazi wapi?", "Tunaanzia Kenya. Kama ungependa Pesara katika nchi yako, <a href=\"/contact\">tuambie</a>."),
]

PAGES["faq.html"] = ("Maswali kuhusu Pesara",
"Majibu ya maswali ya kawaida kuhusu Pesara: Shariah, faida ya Bidhaa za Duka, kuchelewa kulipa, ada, chama, wadhamini na taarifa binafsi.",
"""
<div class="page-hero">
  <div class="wrap narrow">
    <div class="eyebrow">Maswali</div>
    <h1>Maswali ambayo watu hutuuliza</h1>
  </div>
</div>
<section>
  <div class="wrap narrow">
""" + "".join(f"    <details><summary>{q}</summary><p>{a}</p></details>\n" for q, a in FAQ) + """  </div>
</section>
""" + GET_APP)
