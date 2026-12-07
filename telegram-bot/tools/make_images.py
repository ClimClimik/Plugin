"""Генерирует картинки бота (аватар, баннеры) в пиксельном стиле.

Запуск: python3 tools/make_images.py  → файлы появятся в public/
"""
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'public')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'

# Палитры блоков: (верх, левый бок, правый бок) — базовые цвета, текстура добавляется шумом
BLOCKS = {
    'grass': ((96, 178, 64), (134, 96, 67), (104, 74, 52)),
    'stone': ((150, 150, 156), (122, 122, 128), (96, 96, 102)),
    'gold': ((246, 200, 70), (214, 166, 46), (176, 132, 34)),
    'gem': ((92, 224, 230), (60, 180, 190), (42, 140, 152)),
    'tnt': ((214, 64, 52), (184, 48, 40), (150, 36, 30)),
    'purple': ((168, 108, 232), (136, 82, 200), (104, 60, 164)),
}


def jitter(c, rnd, amount=16):
    d = rnd.randint(-amount, amount)
    return tuple(max(0, min(255, v + d)) for v in c)


def face(draw, origin, u, v, n, color_fn):
    ox, oy = origin
    for i in range(n):
        for j in range(n):
            pts = []
            for (a, b) in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                pts.append((ox + u[0] * a / n + v[0] * b / n, oy + u[1] * a / n + v[1] * b / n))
            draw.polygon(pts, fill=color_fn(i, j))


def cube(img, cx, cy, s, kind, seed=0, n=8, outline=True):
    """Изометрический пиксельный куб с центром передней верхней грани в (cx, cy)."""
    rnd = random.Random(seed)
    top, left, right = BLOCKS[kind]
    k = 0.866 * s
    a = (cx - k, cy - s / 2)
    b = (cx, cy - s)
    d = (cx, cy)
    c = (cx + k, cy - s / 2)
    draw = ImageDraw.Draw(img)

    if outline:
        sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        pad = s * 0.08
        sd.polygon([(a[0] - pad, a[1]), (b[0], b[1] - pad), (c[0] + pad, c[1]),
                    (c[0] + pad, c[1] + s + pad), (d[0], d[1] + s + pad * 1.4), (a[0] - pad, a[1] + s + pad)],
                   fill=(0, 0, 0, 110))
        sh = sh.filter(ImageFilter.GaussianBlur(s * 0.06))
        img.alpha_composite(sh)

    def side_color(base, grass_rows):
        def fn(i, j):
            if kind == 'grass' and j < grass_rows:
                g = BLOCKS['grass'][0]
                return jitter(tuple(int(x * (0.82 if base is right else 0.92)) for x in g), rnd)
            if kind in ('stone', 'gold', 'gem') and rnd.random() < 0.12:
                return jitter(tuple(min(255, x + 40) for x in base), rnd, 8)
            return jitter(base, rnd)
        return fn

    face(draw, a, (b[0] - a[0], b[1] - a[1]), (d[0] - a[0], d[1] - a[1]), n, lambda i, j: jitter(top, rnd))
    face(draw, a, (d[0] - a[0], d[1] - a[1]), (0, s), n, side_color(left, 2))
    face(draw, d, (c[0] - d[0], c[1] - d[1]), (0, s), n, side_color(right, 2))
    # блик по рёбрам
    draw.line([a, b, c], fill=(255, 255, 255, 70), width=max(1, int(s / 40)))


def pixel_text(img, xy, text, px, scale, fill, shadow=(0, 0, 0), anchor='mm'):
    """Текст «пикселями»: рисуется мелко без сглаживания и увеличивается."""
    font = ImageFont.truetype(FONT, px)
    tmp = Image.new('L', (1, 1))
    l, t, r, b = ImageDraw.Draw(tmp).textbbox((0, 0), text, font=font)
    w, h = r - l + 2, b - t + 2
    mask = Image.new('L', (w, h), 0)
    md = ImageDraw.Draw(mask)
    md.fontmode = '1'
    md.text((1 - l, 1 - t), text, font=font, fill=255)
    mask = mask.resize((w * scale, h * scale), Image.NEAREST)
    x, y = xy
    if anchor == 'mm':
        x -= mask.width // 2
        y -= mask.height // 2
    elif anchor == 'lm':
        y -= mask.height // 2
    if shadow:
        img.paste(Image.new('RGBA', mask.size, shadow + (255,)), (x + scale, y + scale), mask)
    img.paste(Image.new('RGBA', mask.size, fill + (255,)), (x, y), mask)
    return mask.size


def background(w, h, c1, c2, seed=1, grid=32):
    img = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3)) + (255,))
    rnd = random.Random(seed)
    over = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    for x in range(0, w, grid):
        for y in range(0, h, grid):
            if rnd.random() < 0.18:
                od.rectangle([x, y, x + grid - 1, y + grid - 1], fill=(255, 255, 255, rnd.randint(4, 14)))
    # «звёзды»-пиксели
    for _ in range(70):
        x, y, s = rnd.randrange(w), rnd.randrange(h), rnd.choice((4, 4, 6, 8))
        od.rectangle([x, y, x + s, y + s], fill=(255, 255, 255, rnd.randint(40, 140)))
    img.alpha_composite(over)
    return img


def glow(img, cx, cy, r, color, alpha=120):
    g = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(g).ellipse([cx - r, cy - r, cx + r, cy + r], fill=color + (alpha,))
    img.alpha_composite(g.filter(ImageFilter.GaussianBlur(r * 0.45)))


def banner(name, title, subtitle, c1, c2, accent, cubes, tag=None):
    w, h = 1280, 640
    img = background(w, h, c1, c2, seed=len(name))
    glow(img, 980, 330, 260, accent, 90)
    for (x, y, s, kind) in cubes:
        cube(img, x, y, s, kind, seed=x * 7 + y)
    if tag:
        tw, th = pixel_text(img, (90, 150), tag, 13, 4, (255, 255, 255), shadow=None, anchor='lm')
    pixel_text(img, (86, 290), title[0], 26, 6, (255, 255, 255), shadow=(20, 20, 30), anchor='lm')
    if len(title) > 1:
        pixel_text(img, (86, 420), title[1], 26, 6, accent, shadow=(20, 20, 30), anchor='lm')
    pixel_text(img, (90, 540), subtitle, 14, 3, (225, 230, 240), shadow=(10, 10, 20), anchor='lm')
    img.convert('RGB').save(os.path.join(OUT, name), quality=90)


def avatar():
    """Аватар: пирамида из трёх блоков (трава, золото, алмаз) на тёмно-фиолетовом фоне."""
    s = 640
    img = background(s, s, (40, 26, 72), (12, 10, 28), seed=11, grid=40)
    glow(img, 320, 320, 260, (170, 120, 255), 120)
    size, cx, cy = 118, 320, 335
    k = 0.866 * size
    cube(img, cx, cy - size, size, 'grass', seed=7)          # верхний
    cube(img, cx - k, cy + size / 2, size, 'gold', seed=5)    # передний левый
    cube(img, cx + k, cy + size / 2, size, 'gem', seed=6)     # передний правый
    img.convert('RGB').save(os.path.join(OUT, 'avatar.jpg'), quality=93)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    avatar()
    banner('banner.jpg', ['PLUGINS', 'SHOP'], 'Minecraft PE · Bedrock Edition',
           (30, 36, 70), (12, 14, 32), (120, 230, 120),
           [(1010, 250, 150, 'grass'), (935, 470, 95, 'gold'), (1150, 450, 100, 'gem'), (1150, 150, 60, 'stone')],
           tag='МАГАЗИН ПЛАГИНОВ')
    banner('pe.jpg', ['POCKET', 'EDITION'], 'Плагины для PocketMine-MP',
           (26, 52, 44), (10, 22, 20), (120, 230, 150),
           [(1000, 260, 150, 'grass'), (940, 480, 85, 'stone'), (1170, 450, 90, 'gold')],
           tag='РАЗДЕЛ · PE')
    banner('bedrock.jpg', ['BEDROCK', 'EDITION'], 'Аддоны и плагины Bedrock',
           (46, 30, 70), (16, 10, 30), (190, 140, 255),
           [(1075, 250, 140, 'purple'), (965, 500, 80, 'gem'), (1185, 470, 80, 'stone')],
           tag='РАЗДЕЛ · BEDROCK')
    banner('order.jpg', ['ПЛАГИН', 'НА ЗАКАЗ'], 'Напишем плагин под ваш сервер',
           (60, 36, 20), (22, 12, 8), (255, 170, 70),
           [(1095, 240, 135, 'tnt'), (1185, 490, 75, 'gold'), (1225, 110, 45, 'stone')],
           tag='СВОЙ ПЛАГИН')
    banner('about.jpg', ['КТО', 'МЫ'], 'Опытные разработчики · поддержка',
           (20, 44, 66), (8, 16, 28), (110, 200, 255),
           [(1095, 240, 135, 'gem'), (1185, 490, 75, 'grass'), (1225, 110, 45, 'gold')],
           tag='О МАГАЗИНЕ')
    print('ok')
