#!/usr/bin/env python3
"""Збирає index.html: вбудовує копії JSON-файлів як запасні дані й додає обгортку документа.
Запуск: python3 scripts/build.py"""
import hashlib, json, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
FILES = ["pages.json", "classes.json", "former-staff.json", "announcement.json", "site.json", "menu.json", "achievements.json", "cabinets.json", "boards.json", "clubs.json", "links.json", "posts.json", "posts-manual.json", "gallery.json", "alumni.json", "staff.json", "docs.json", "streets.json", "schedule.json", "events.json", "polls.json"]
blocks = "".join(
    '<script type="application/json" id="data-%s">%s</script>\n' % (f, (root/f).read_text().strip().replace("</", "<\\/"))
    for f in FILES)
src = root/"src/page.html"
en = (root/"i18n/en.json").read_text().strip().replace("</", "<\\/")
i18n = '<!--I18N-->\n<script type="application/json" id="i18n-en">%s</script>\n<!--/I18N-->' % en
page = re.sub(r"<!--DATA-->.*?<!--/DATA-->", lambda m: "<!--DATA-->\n" + blocks + "<!--/DATA-->", src.read_text(), flags=re.S)
page = re.sub(r"<!--I18N-->.*?<!--/I18N-->", lambda m: i18n, page, flags=re.S)
# поділ допису на заголовок і текст: одна функція для сайту й скриптів
head_js = (root/"scripts/headline.mjs").read_text()
head_js = re.sub(r"^(?=.)", "  ", head_js[head_js.index("export function"):].replace("export ", "", 1), flags=re.M)
page, n = re.subn(r"( *// <headline>[^\n]*\n).*?( *// </headline>)", lambda m: m[1] + head_js + m[2], page, flags=re.S)
assert n == 1, "у src/page.html немає місця для scripts/headline.mjs"
# дизайнерські теми: адреси їхніх файлів (з відбитком вмісту — після зміни файла браузери візьмуть новий, а не збережений)
# і тема для першого відвідування — поки не завантажено site.json
themes = {f.stem: "themes/%s?v=%s" % (f.name, hashlib.md5(f.read_bytes()).hexdigest()[:8]) for f in sorted((root/"themes").glob("*.js"))}
start = json.loads((root/"site.json").read_text()).get("palette") or "forest"
for mark, value in (("scenes", themes), ("palette", start)):
    page, n = re.subn(r"/\*<%s>\*/.*?/\*</%s>\*/" % (mark, mark), lambda m: "/*<%s>*/%s/*</%s>*/" % (mark, json.dumps(value), mark), page)
    assert n == 1, "у src/page.html немає місця для " + mark
src.write_text(page)
# адреса сайту для пошукових систем (canonical, robots.txt, опис закладу): домен із файла CNAME, як і в scripts/news-pages.mjs
cname = root/"CNAME"
SITE = "https://" + ((cname.read_text().strip() if cname.exists() else "") or "education-zakarpattia-ua.github.io/kushnytsia-lyceum")
import json as _json
_site = _json.loads((root/"site.json").read_text()) if (root/"site.json").exists() else {}
_org = {
    "@context": "https://schema.org", "@type": "School",
    "name": "Кушницький ліцей",
    "alternateName": ["Кушницький ліцей Керецьківської сільської ради", "Kushnytsia Lyceum"],
    "url": SITE + "/", "logo": SITE + "/brand/logo.png", "image": SITE + "/brand/og-image.jpg",
    "foundingDate": "1953",
    "telephone": "+380314473393",
    "email": _site.get("email") or "kyshnica-soh@ukr.net",
    "address": {"@type": "PostalAddress", "streetAddress": "вул. Шкільна, 29", "addressLocality": "с. Кушниця",
                "addressRegion": "Закарпатська область", "postalCode": "90151", "addressCountry": "UA"},
    "sameAs": [u for u in ["https://www.facebook.com/1480116371853200", _site.get("telegram")] if u],
}
(root/"robots.txt").write_text("User-agent: *\nDisallow: /admin/\n\nSitemap: " + SITE + "/sitemap.xml\n")
# sitemap.xml створює scripts/news-pages.mjs: у ньому є й сторінки новин
head = ('<!doctype html>\n<html lang="uk">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        '<meta name="color-scheme" content="light dark">\n'
        '<meta name="theme-color" content="#f4f6f3" media="(prefers-color-scheme: light)">\n'
        '<meta name="theme-color" content="#0e1613" media="(prefers-color-scheme: dark)">\n'
        '<meta name="description" content="Кушницький ліцей Керецьківської сільської ради, с. Кушниця, Хустський район, Закарпатська область: новини, розклад уроків і дзвінків, вчителі, вступ, документи. Kushnytsia Lyceum.">\n'
        '<link rel="canonical" href="' + SITE + '/">\n'
        # підтвердження власника сайту в Google Search Console
        '<meta name="google-site-verification" content="-oFgTwzMq6SbGR4yYauMEXdXMyvgNHHdT_27S4eGG3Y">\n'
        # для пошукових систем: що це школа, адреса, контакти (Schema.org)
        '<script type="application/ld+json">' + _json.dumps(_org, ensure_ascii=False) + '</script>\n'
        # логотип: вкладка браузера, іконка на телефоні, прев'ю посилання в месенджерах і соцмережах
        '<link rel="icon" href="favicon.ico" sizes="48x48">\n'
        '<link rel="icon" href="brand/logo-192.png" type="image/png" sizes="192x192">\n'
        '<link rel="apple-touch-icon" href="brand/apple-touch-icon.png">\n'
        # сайт як додаток: можна додати на головний екран телефона
        '<link rel="manifest" href="manifest.webmanifest">\n'
        '<meta name="apple-mobile-web-app-capable" content="yes">\n'
        '<meta name="mobile-web-app-capable" content="yes">\n'
        '<meta name="apple-mobile-web-app-title" content="Ліцей">\n'
        '<meta name="apple-mobile-web-app-status-bar-style" content="default">\n'
        '<meta property="og:type" content="website">\n'
        '<meta property="og:title" content="Кушницький ліцей">\n'
        '<meta property="og:description" content="Новини, розклад, події й документи ліцею в с. Кушниця, Закарпаття.">\n'
        '<meta property="og:url" content="' + SITE + '/">\n'
        '<meta property="og:image" content="' + SITE + '/brand/og-image.jpg">\n'
        '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n'
        # лічильник відвідувань без cookies; статистику видно на сторінці /admin/stats/
        '<script src="stats.js" defer></script>\n</head>\n<body>\n')
(root/"index.html").write_text(head + page + "\n</body>\n</html>\n")
print("ok", len(page)//1024, "KB")
