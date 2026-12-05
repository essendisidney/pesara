"""Fill the website's FAQ pages (web/faq.html, web/sw/faq.html) from app/src/lib/faq.ts.

The app's Help page and the website read the same questions, so an answer changes in one place.
Only the member sections go on the website; "For the team" stays in the app. Run from the repo root:
    python3 tools/faq_to_web.py
"""
import html, json, re, subprocess, sys

data = json.loads(subprocess.check_output(
    ['node', '--experimental-strip-types', '--no-warnings', '-e',
     "import('./app/src/lib/faq.ts').then(m => process.stdout.write(JSON.stringify(m.FAQ)))"]))

for path, lang in (('web/faq.html', 'en'), ('web/sw/faq.html', 'sw')):
    s = open(path, encoding='utf-8').read()
    secs = [x for x in data if not x.get('staff')]
    body = []
    for sec in secs:
        body.append(f'    <h2 class="faq-h">{html.escape(sec[lang])}</h2>')
        for f in sec['items']:
            q, a = f[lang]
            body.append(f'    <details id="{sec["id"]}-{f["id"]}"><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>')
    start = s.index('<section>\n  <div class="wrap narrow">\n', s.index('page-hero')) + len('<section>\n  <div class="wrap narrow">\n')
    end = s.index('  </div>\n</section>', start)
    s = s[:start] + '\n'.join(body) + '\n' + s[end:]
    ld = {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
        {'@type': 'Question', 'name': f[lang][0], 'acceptedAnswer': {'@type': 'Answer', 'text': f[lang][1]}}
        for sec in secs for f in sec['items']]}
    s = re.sub(r'<script type="application/ld\+json">\{"@context": ?"https://schema.org", ?"@type": ?"FAQPage".*?</script>',
               lambda m: '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>', s, count=1, flags=re.S)
    open(path, 'w', encoding='utf-8').write(s)
    print(path, sum(len(x['items']) for x in secs), 'questions')
