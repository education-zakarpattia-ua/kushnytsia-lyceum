"""Обкладинки для новин старого сайту, у яких є лише посилання на відео у Facebook.

На kyshnica-soh.ucoz.ua новини здебільшого публікують без фото, з посиланням на відео. Тоді беремо зображення,
яке Facebook указує для попереднього перегляду цього посилання (og:image — його ж показують Telegram і Viber),
зазвичай кадр із відео. Так само робить синхронізація Facebook для репостів із групи: scripts/fb-cover.mjs,
там і про правила Facebook. Публічну сторінку читаємо без входу й без маскування під браузер, потроху за запуск,
а якщо Facebook відмовляє, до наступного запуску нічого не питаємо.

Викликає scripts/sync-ucoz.py. Кадр зберігається в archive/news/old-<номер>-cover.jpg.
"""
import html
import io
import json
import os
import re
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

COVERS = int(os.environ.get("UCOZ_COVERS") or 6)  # для скількох новин за один запуск; 0 — вимкнути
DAYS = int(os.environ.get("UCOZ_COVER_DAYS") or 120)  # давніші новини лишаються з тематичною обкладинкою
PAUSE = 3  # секунд між запитами до Facebook
RETRY = [0, 1, 12, 48]  # через скільки годин після попередньої невдачі пробувати знову
FOCUS = 20  # високий кадр на картці новини видно не весь: показуємо частину ближче до верху, де зазвичай обличчя (%)
UA = {"User-Agent": "link-preview/1.0"}

# посилання саме на допис чи відео, а не на сторінку, групу або хештег
FB_POST = re.compile(r"https?://(?:[\w-]+\.)?(?:facebook\.com/(?:share/|reel/|watch/?\?v=|groups/[^/]+/(?:permalink|posts)/|[^/]+/(?:videos|posts)/|photo)|fb\.watch/)")
# новини про дітей з особливими освітніми потребами обкладинки не отримують: кадр показав би саме цих дітей
SENSITIVE = re.compile(r"(?<!\w)ООП(?!\w)|особлив\w*\s+освітн\w*\s+потреб|інклюз|інвалід", re.I)


def fb_link(post):
    return next((x["url"] for x in post.get("links") or [] if FB_POST.match(x.get("url") or "")), "")


def drop(root, post):
    """Прибирає автоматичну обкладинку разом із файлом."""
    for f in post.get("images") or []:
        if f.endswith("-cover.jpg"):
            (root / f).unlink(missing_ok=True)
    post["images"] = []
    post.pop("cover", None)
    post.pop("focus", None)


def preview_of(page):
    """Код сторінки → адреса кадру; "" — допис його не має; None — це не сторінка допису (вхід, видалене відео)."""
    og = {}
    for tag in re.findall(r"<meta\b[^>]*>", page, re.I):
        p, c = re.search(r'property="og:(url|image)"', tag, re.I), re.search(r'content="([^"]*)"', tag, re.I)
        if p and c:
            og.setdefault(p[1].lower(), html.unescape(c[1]))
    if not re.search(r"facebook\.com/.*\b(videos|posts|permalink|reel|watch|photo)", og.get("url", "")):
        return None
    u = urllib.parse.urlsplit(og.get("image", ""))
    host = u.hostname or ""
    # фото профілю (…/t39.30808-1/…) і службові картинки Facebook — не з допису
    own = u.scheme == "https" and re.search(r"\.(fbcdn\.net|fbsbx\.com)$", host) and not host.startswith("static.") and not re.search(r"/t\d+\.\d+-1/", u.path)
    return og["image"] if own else ""


def get(url, limit):
    url = urllib.parse.quote(url, safe="%/:=&?~#+!$,;'@()*[]")
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=25) as r:
        return r.read(limit)


def find_cover(link):
    """Посилання → адреса кадру або "". Помилка — Facebook не показав сторінку."""
    image = preview_of(get(link, 5_000_000).decode("utf-8", "replace"))
    if image is None:
        raise RuntimeError("за посиланням немає сторінки допису")
    return image


def is_blank(im):
    """Чорний чи однотонний кадр: відео починається з темного екрана (розкид яскравості 5; у справжніх фото — від 36)."""
    from PIL import ImageStat
    return ImageStat.Stat(im.convert("L").resize((64, 64))).stddev[0] < 15


def band(im):
    """Де в кадрі стоїть фото: (верх, низ, чи смуги чорні) або None, якщо воно на весь кадр.

    Шукаємо два рядки, на яких яскравість стрибає щонайменше на пів ширини кадру: вони однаково далеко
    від середини, а поза ними немає чітких деталей (смуга чорна або розмита).
    """
    from PIL import Image, ImageFilter
    n, h, grey = 48, im.height, im.convert("L")
    if h < 200:
        return None
    light = grey.resize((n, h), Image.BOX).tobytes()
    edges = grey.filter(ImageFilter.FIND_EDGES).resize((n, h), Image.BOX).tobytes()
    lines = [y for y in range(2, h - 2) if sum(abs(light[(y + 1) * n + x] - light[(y - 1) * n + x]) >= 8 for x in range(n)) >= n * .45]
    sharp = [0]  # сума чітких клітинок у рядках 0…y
    for y in range(h):
        sharp.append(sharp[-1] + sum(v >= 4 for v in edges[y * n:(y + 1) * n]))
    best = None
    for a in (y for y in lines if .04 * h <= y <= .46 * h):
        for b in (y for y in lines if .54 * h <= y <= .96 * h and abs(a - (h - y)) <= .025 * h):
            outside = (sharp[a - 3] + sharp[h] - sharp[b + 4]) / (a - 3 + h - b - 4)
            inside = (sharp[b - 3] - sharp[a + 4]) / (b - a - 7)
            if outside <= .4 * inside and (not best or outside / inside < best[0]):
                best = (outside / inside, a, b)
    if not best:
        return None
    a, b = best[1:]
    bars = light[:(a - 2) * n] + light[(b + 3) * n:]
    black = sum(bars) / len(bars) < 20
    if black:  # тут межу видно точно: перший і останній рядок, де світиться хоча б третина ширини (напис програми — менше)
        lit = [y for y in range(h) if sum(v > 24 for v in light[y * n:(y + 1) * n]) > n * .3]
        a, b = min([a, *lit]), max([b, *lit])
    return a, b, black


def trim(im):
    """Зрізає смуги навколо фото: відео з телефона вертикальне, а фото в ньому часто стоїть посередині."""
    from PIL import Image
    w, h = im.size
    found = band(im)
    if found:
        a, b, black = found
        a, b = (a + 2, b - 1) if black else (a - .03 * h, b + .03 * h)  # біля розмитої смуги межа неточна
        extra = max(0, w * 9 / 16 - (b - a)) / 2  # не вужче за картку новини
        im = im.crop((0, max(0, round(a - extra)), w, min(h, round(b + extra))))
    sides = band(im.transpose(Image.Transpose.TRANSPOSE))
    if sides and sides[2]:  # з боків — лише чорні: розмиті на широкій картці не заважають
        im = im.crop((sides[0] + 2, 0, sides[1] - 1, im.height))
    return im


def save_cover(src, path):
    """Зберігає зменшений кадр і повертає його розмір; None — кадр порожній."""
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(get(src, 20_000_000)))).convert("RGB")
    if is_blank(im):
        return None
    im = trim(im)
    im.thumbnail((1200, 1280))
    im.save(path, "JPEG", quality=75, optimize=True, progressive=True)
    return im.size


def read(root, name):
    try:
        return json.loads((root / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def norm(t):
    return re.sub(r"[^0-9a-zа-яіїєґ]+", "", str(t or "").lower())


def from_facebook(root):
    """Чи та сама новина вже є з Facebook (тоді сайт показує той допис). Правило — як у scripts/news.mjs."""
    keys = set()
    for p in read(root, "posts.json").get("posts", []):
        text = str(p.get("text") or "").strip()
        keys.add(str(p.get("date"))[:10] + "|" + norm(text.split("\n")[0])[:24])
        if len(norm(text)) >= 30:
            keys.add("t|" + norm(text)[:60])
    return lambda a: a["date"][:10] + "|" + norm(a["title"])[:24] in keys or any(
        len(t) >= 30 and "t|" + t[:60] in keys for t in (norm(a["text"]), norm(a["title"] + a["text"])))


def run(root, posts, remote):
    """posts — новини за id (змінюються на місці); remote — адреси кадрів для Viber. Повертає рядок для журналу."""
    edits = read(root, "data/fb-edits.json")
    own = {e["num"]: e for e in edits.get("items", []) if e.get("num")}
    hidden = set(edits.get("hidden", []))
    for p in posts.values():
        # новину сховано чи видалено або ввімкнено «Без фото з Facebook»: файл із сайту теж прибираємо
        if p.get("cover") and (p["id"] in hidden or own.get(p["id"], {}).get("nophoto")):
            drop(root, p)
    if COVERS <= 0:
        return ""

    now, same = datetime.now(timezone.utc), from_facebook(root)

    def tries(p):
        return p.get("coverTry", {}).get("n", 0)

    def due(p):
        if p.get("images") or not fb_link(p) or p["id"] in hidden or SENSITIVE.search(p["title"] + "\n" + p["text"]):
            return False
        e = own.get(p["id"], {})
        if e.get("nophoto") or e.get("image") or tries(p) >= len(RETRY):
            return False
        if now - datetime.fromisoformat(p["date"]) > timedelta(days=DAYS) or same(p):
            return False
        return not tries(p) or now - datetime.fromisoformat(p["coverTry"]["at"]) >= timedelta(hours=RETRY[tries(p)])

    # спершу ті, яких ще не пробували, новіші — першими
    queue = sorted(sorted(filter(due, posts.values()), key=lambda p: p["date"], reverse=True), key=tries)
    found = blank = none = refused = 0
    for p in queue[:COVERS]:
        if p is not queue[0]:
            time.sleep(PAUSE)
        n = tries(p) + 1
        try:
            src = find_cover(fb_link(p))
        except Exception as e:  # noqa: BLE001
            refused += 1
            print(f"Обкладинка для {p['id']}: Facebook не відповів як слід ({e}).")
        else:
            refused = 0
            try:
                name = f"archive/news/{p['id']}-cover.jpg"
                size = save_cover(src, root / name) if src else None
                if size:
                    p["images"], p["cover"] = [name], True
                    if size[1] > size[0]:
                        p["focus"] = FOCUS
                    p.pop("coverTry", None)
                    remote["old:" + p["id"]] = src
                    found += 1
                    continue
                if src:
                    blank += 1
                    n = len(RETRY)  # кадр уже не зміниться, тому більше не пробуємо
            except Exception as e:  # noqa: BLE001
                print(f"Обкладинка для {p['id']}: не вдалося зберегти кадр ({e}).")
        none += 1
        p["coverTry"] = {"n": n, "at": now.isoformat(timespec="seconds")}
        if refused == 2:  # одне посилання може бути просто мертвим, а два поспіль — це вже відмова
            print("Решту обкладинок спробую наступного разу.")
            break
    if not queue:
        return ""
    return f"Новин без фото з відео у Facebook: {len(queue)}, нових обкладинок: {found}, без зображення: {none}" + (f" (порожніх кадрів: {blank})" if blank else "") + "."
