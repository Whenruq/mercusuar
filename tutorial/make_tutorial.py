from PIL import Image, ImageDraw, ImageFont, ImageOps
import os

W, H = 1080, 1920
BG_TOP = (7, 17, 34)
BG_BOT = (13, 38, 66)
CARD = (16, 42, 72)
CARD_EDGE = (38, 84, 128)
YELLOW = (255, 196, 38)
TEAL = (45, 212, 191)
WHITE = (245, 248, 252)
MUTED = (178, 198, 220)
DARK = (20, 26, 36)

FD = "/usr/share/fonts/truetype/dejavu/"
def font(size, bold=True):
    return ImageFont.truetype(FD + ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"), size)

img = Image.new("RGB", (W, H), BG_TOP)
px = img.load()
for y in range(H):
    t = y / H
    c = tuple(int(BG_TOP[i] + (BG_BOT[i] - BG_TOP[i]) * t) for i in range(3))
    for x in range(0, W, 4):
        for dx in range(4):
            px[x + dx, y] = c
d = ImageDraw.Draw(img, "RGBA")

def center_text(y, text, f, fill=WHITE):
    tw = d.textlength(text, font=f)
    d.text(((W - tw) / 2, y), text, font=f, fill=fill)
    return y + f.size

def wrap(text, f, max_w):
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if d.textlength(trial, font=f) <= max_w:
            cur = trial
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines

# Header
y = 36
y = center_text(y, "CARA MAIN MERCUSUAR", font(62), YELLOW) + 6
y = center_text(y, "Selamatkan kapal pakai napas, kedip, denyut, dan bicaramu", font(31, False), MUTED) + 22

# Scene image
scene_path = os.path.expanduser("~/workspace/presage-challenge/android/preview-v2.png")
scene = Image.open(scene_path).convert("RGB")
box_w, box_h = W - 80, 248
scene = ImageOps.fit(scene, (box_w, box_h), centering=(0.5, 0.38))
mask = Image.new("L", (box_w, box_h), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, box_w, box_h], 28, fill=255)
img.paste(scene, (40, y), mask)
d.rounded_rectangle([40, y, 40 + box_w, y + box_h], 28, outline=CARD_EDGE, width=3)
# caption chip on scene
chip = "Napas pelan = kabut tipis, kapal kelihatan"
cf = font(30)
cw = d.textlength(chip, font=cf) + 44
cx, cy = (W - cw) / 2, y + box_h - 66
d.rounded_rectangle([cx, cy, cx + cw, cy + 50], 25, fill=(5, 14, 28, 205))
d.text((cx + 22, cy + 8), chip, font=cf, fill=WHITE)
y += box_h + 24

steps = [
    ("1", "Siapkan posisi",
     "Sandarkan HP agak jauh. Wajah dan dada atas harus terlihat kamera, cahaya dari depan. Tempel kunci, centang persetujuan, tekan Mulai kamera."),
    ("2", "Napas pelan dan teratur",
     "Napas pelan menipiskan kabut. Napas cepat bikin kabut tebal dan kapal susah kelihatan. Target santai sekitar 6 napas per menit."),
    ("3", "Kedip saat kapal di zona kuning",
     "Kapal masuk zona sorot kuning, kedipkan mata untuk menyalakan lampu dan menyelamatkannya. Susah tepat waktu? Tekan tombol kuning Nyalakan lampu."),
    ("4", "Bicara dan denyut ikut main",
     "Bicara menghentikan kapal baru, jadi diam saat ingin kapal berikutnya. Denyut mengatur besar ombak. Satu shift 90 detik."),
    ("5", "Zoom biar kapal jelas (v3)",
     "Cubit layar untuk zoom, atau pakai tombol + dan -. Ketuk dua kali untuk balik ke tampilan awal."),
]

for num, title, desc in steps:
    tf, df = font(40), font(30, False)
    lines = wrap(desc, df, W - 80 - 118)
    card_h = 58 + len(lines) * 40 + 18
    d.rounded_rectangle([40, y, W - 40, y + card_h], 26, fill=CARD, outline=CARD_EDGE, width=2)
    # number circle
    r = 34
    ccx, ccy = 40 + 58, y + card_h // 2
    d.ellipse([ccx - r, ccy - r, ccx + r, ccy + r], fill=YELLOW)
    nw = d.textlength(num, font=font(42))
    d.text((ccx - nw / 2, ccy - 30), num, font=font(42), fill=DARK)
    tx = 40 + 118
    d.text((tx, y + 16), title, font=tf, fill=WHITE)
    ly = y + 68
    for ln in lines:
        d.text((tx, ly), ln, font=df, fill=MUTED)
        ly += 40
    y += card_h + 16

# Sensor box
sensor_text = ("Denyut dari perubahan warna kulit wajah tiap detak jantung. "
               "Napas dari gerakan dada, kedip dari kelopak mata, bicara dari mulut. "
               "Cahaya atau posisi buruk = angka kosong plus panduan perbaikan, bukan angka palsu. "
               "Ini game, bukan alat medis.")
sensor_lines = wrap(sensor_text, font(29, False), W - 144)
box_h = 70 + len(sensor_lines) * 38 + 14
d.rounded_rectangle([40, y, W - 40, y + box_h], 26, fill=(10, 52, 58), outline=TEAL, width=2)
d.text((72, y + 16), "Sensornya apa? Cuma kamera depan HP-mu", font=font(37), fill=TEAL)
ly = y + 70
for ln in sensor_lines:
    d.text((72, ly), ln, font=font(29, False), fill=WHITE)
    ly += 38
y += box_h + 16

# Weather / audio strip
weather_lines = wrap("Hujan, badai, petir, salju, tornado air. Poin berlipat, ada suara ombak, angin, dan klakson kapal.", font(29, False), W - 144)
strip_h = 70 + len(weather_lines) * 38 + 14
d.rounded_rectangle([40, y, W - 40, y + strip_h], 26, fill=(58, 42, 8), outline=YELLOW, width=2)
d.text((72, y + 16), "Di v3: cuaca dan suara ikut tantangan", font=font(37), fill=YELLOW)
ly = y + 70
for ln in weather_lines:
    d.text((72, ly), ln, font=font(29, False), fill=WHITE)
    ly += 38
y += strip_h + 18

center_text(y, "Angka sinyal di layar bukan tombol. Tombol Berhenti mengakhiri sesi.", font(29, False), MUTED)

out = os.path.expanduser("~/workspace/presage-challenge/tutorial/cara-main-mercusuar.png")
os.makedirs(os.path.dirname(out), exist_ok=True)
img.save(out, optimize=True)
print(out, img.size, os.path.getsize(out))
