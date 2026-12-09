"""Genera themes/fuwatalk/theme.json y su fondo con la paleta de FuwaTalk.

Uso: python tools/make-fuwatalk-theme.py
Paleta copiada de VRCTranslator/vrct/ui/theme.py (rosa, lavanda y celeste sobre morado noche).
"""

import json
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "themes" / "fuwatalk"
BASE_URL = "https://samyfuwa.github.io/revenge-audio-plugins/themes/fuwatalk/"

PINK = "#FF9CCB"
LAVENDER = "#A99BFF"
SKY = "#6FD3FF"
INK = "#2B1B57"
ACCENT = "#C3A6FF"
BG = "#21143A"  # morado noche con un punto de rosa
PANEL = "#2A2049"
PANEL2 = "#372B5E"
BORDER = "#51417F"
TEXT = "#F8F4FF"
MUTED = "#C0B4E2"
DANGER = "#FF86A6"
OK = "#82EBB9"
WARN = "#FFD27F"
DEEP = "#1A0F2E"  # algo más oscuro que BG, para la barra de servidores


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    ra, rb = rgb(a), rgb(b)
    return "#%02X%02X%02X" % tuple(round(x + (y - x) * t) for x, y in zip(ra, rb))


def alpha(h, a):
    return h + "%02X" % round(a * 255)


def brand_ramp():
    """Escala BRAND_100..900 centrada en la lavanda: claro hacia blanco, oscuro hacia INK."""
    steps = [100, 130, 160, 200, 230, 260, 300, 330, 345, 360, 400, 430, 460, 500,
             530, 560, 600, 630, 660, 700, 730, 760, 800, 830, 860, 900]
    ramp = {}
    for s in steps:
        if s <= 500:
            ramp["BRAND_%d" % s] = mix("#FFFFFF", LAVENDER, (s - 100) / 400 * 0.85 + 0.15)
        else:
            ramp["BRAND_%d" % s] = mix(LAVENDER, "#0B0717", (s - 500) / 400)
    return ramp


# --- Nombres de color actuales de Discord ---
# Discord renombró sus colores con el rediseño (BG_BASE_PRIMARY, BACKGROUND_BASE_LOW, TEXT_DEFAULT…).
# Tomamos la lista completa de nombres de un theme moderno y mantenido, y pasamos cada color a la
# paleta de FuwaTalk según su papel: fondos/textos por luminosidad, acentos y estados por tono.
TEMPLATE_URL = "https://raw.githubusercontent.com/0nlyrisk/Coffee-Theme/refs/heads/main/Coffee%20%E2%99%A8%20Theme"
NEUTRAL_RAMP = [DEEP, BG, PANEL, PANEL2, BORDER, "#8F82B8", MUTED, TEXT]


def hsl(h):
    import colorsys
    r, g, b = (c / 255 for c in rgb(h))
    hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
    return hh * 360, ss, ll


def split_alpha(value):
    v = value.strip()
    if not v.startswith("#") or len(v) not in (7, 9):
        return None, ""
    return v[:7], v[7:]


def recolor_factory(template_colors):
    neutrals = []
    for c in template_colors:
        base, _ = split_alpha(c)
        if base and not is_accent(base):
            neutrals.append(hsl(base)[2])
    lo, hi = (min(neutrals), max(neutrals)) if neutrals else (0.0, 1.0)
    ramp_l = [hsl(c)[2] for c in NEUTRAL_RAMP]

    def neutral(l):
        t = 0.0 if hi == lo else (l - lo) / (hi - lo)
        target = ramp_l[0] + max(0.0, min(1.0, t)) * (ramp_l[-1] - ramp_l[0])
        for i in range(len(NEUTRAL_RAMP) - 1):
            a, b = ramp_l[i], ramp_l[i + 1]
            if a <= target <= b:
                return mix(NEUTRAL_RAMP[i], NEUTRAL_RAMP[i + 1], 0 if b == a else (target - a) / (b - a))
        return NEUTRAL_RAMP[-1]

    def recolor(value):
        base, a = split_alpha(value)
        if not base:
            return value
        h, s, l = hsl(base)
        if is_accent(base):
            if (h < 15 or h >= 340) and s > 0.45:
                out = DANGER
            elif 80 <= h < 170:
                out = OK
            elif 45 <= h < 70 and l > 0.5:
                out = WARN
            elif 170 <= h < 250:
                out = SKY
            elif l > 0.68:
                out = PINK
            else:
                out = mix(LAVENDER, INK, max(0.0, min(0.6, (0.55 - l) * 1.5)))
        else:
            out = neutral(l)
        return out + a

    return recolor


def is_accent(base):
    h, s, l = hsl(base)
    return s > 0.42 and 0.28 < l < 0.9


def modern_colors():
    """Devuelve (semantic, raw) con todos los nombres actuales, recoloreados a la paleta FuwaTalk."""
    import urllib.request
    tpl = json.loads(urllib.request.urlopen(TEMPLATE_URL, timeout=30).read().decode("utf-8"))
    sem_t, raw_t = tpl.get("semanticColors", {}), tpl.get("rawColors", {})
    colors = [v[0] for v in sem_t.values() if v and isinstance(v[0], str)] + [v for v in raw_t.values() if isinstance(v, str)]
    recolor = recolor_factory(colors)
    sem = {k: [recolor(v[0])] for k, v in sem_t.items() if v and isinstance(v[0], str)}
    raw_out = {k: recolor(v) for k, v in raw_t.items() if isinstance(v, str)}
    # Los grises base (NEUTRAL_n) y los blancos translúcidos (OPACITY_n) son los del texto:
    # en el theme de origen están teñidos, así que aquí se fuerzan a la escala neutra / blanco.
    for k, v in raw_t.items():
        base, a = split_alpha(v) if isinstance(v, str) else (None, "")
        if base and re.fullmatch(r"NEUTRAL_\d+", k):
            raw_out[k] = neutral_by_step(int(k.split("_")[1]))
        elif base and re.fullmatch(r"OPACITY_\d+", k):
            raw_out[k] = TEXT + a
    # Textos que la conversión dejó en rosa: blancos, salvo los que deben destacar.
    for k, v in sem.items():
        if v[0][:7].upper() == PINK and re.search(r"TEXT|HEADING|NAME", k) and not re.search(r"BRAND|MENTION|CODE", k):
            sem[k] = [TEXT + v[0][7:]]
    return sem, raw_out


def neutral_by_step(n):
    """NEUTRAL_1 es casi blanco y NEUTRAL_100 casi negro: se reparte sobre la escala de FuwaTalk."""
    ramp = NEUTRAL_RAMP[::-1]  # de TEXT a DEEP
    t = max(0.0, min(1.0, (n - 1) / 99)) * (len(ramp) - 1)
    i = min(int(t), len(ramp) - 2)
    return mix(ramp[i], ramp[i + 1], t - i)


def neutral_of(base):
    """Pasa un gris por luminosidad a la escala neutra de FuwaTalk (claro → texto, oscuro → fondo)."""
    l = hsl(base)[2]
    i = min(len(NEUTRAL_RAMP) - 1, max(0, round(l * (len(NEUTRAL_RAMP) - 1))))
    return NEUTRAL_RAMP[i]


def modern_overrides():
    """Colores clave fijados a mano sobre los nombres nuevos (ganan a la conversión automática)."""
    s = {
        "BG_BASE_PRIMARY": BG, "BG_BASE_SECONDARY": PANEL, "BG_BASE_TERTIARY": DEEP,
        "BG_SURFACE_RAISED": PANEL2, "BG_SURFACE_OVERLAY": PANEL, "BG_SURFACE_OVERLAY_TMP": PANEL,
        "BG_BACKDROP": alpha(DEEP, 0.8), "BG_BRAND": LAVENDER,
        "BG_MOD_FAINT": alpha(LAVENDER, 0.08), "BG_MOD_SUBTLE": alpha(LAVENDER, 0.14), "BG_MOD_STRONG": alpha(LAVENDER, 0.24),
        "BACKGROUND_BASE_LOWEST": DEEP, "BACKGROUND_BASE_LOWER": BG, "BACKGROUND_BASE_LOW": BG,
        "BACKGROUND_SURFACE_HIGH": PANEL, "BACKGROUND_SURFACE_HIGHER": PANEL2, "BACKGROUND_SURFACE_HIGHEST": PANEL2,
        "BACKGROUND_BRAND": LAVENDER,
        "BACKGROUND_MOD_SUBTLE": alpha(LAVENDER, 0.10), "BACKGROUND_MOD_MUTED": alpha(LAVENDER, 0.08),
        "BACKGROUND_MOD_NORMAL": alpha(LAVENDER, 0.16), "BACKGROUND_MOD_STRONG": alpha(LAVENDER, 0.24),
        "BORDER_SUBTLE": alpha(BORDER, 0.6), "BORDER_MUTED": alpha(BORDER, 0.8), "BORDER_NORMAL": BORDER, "BORDER_STRONG": LAVENDER,
        "TEXT_DEFAULT": TEXT, "TEXT_STRONG": "#FFFFFF", "TEXT_SUBTLE": MUTED, "TEXT_MUTED": MUTED,
        "TEXT_LINK": SKY, "TEXT_BRAND": PINK, "TEXT_FEEDBACK_CRITICAL": DANGER, "TEXT_FEEDBACK_POSITIVE": OK,
        "TEXT_FEEDBACK_WARNING": WARN,
        "INTERACTIVE_TEXT_DEFAULT": MUTED, "INTERACTIVE_TEXT_HOVER": TEXT, "INTERACTIVE_TEXT_ACTIVE": "#FFFFFF",
        "INPUT_TEXT_DEFAULT": TEXT, "INPUT_PLACEHOLDER_TEXT_DEFAULT": mix(MUTED, BG, 0.3),
        "CHAT_INPUT_SEND_BUTTON_ACTIVE_BACKGROUND": PINK,
        "ANDROID_NAVIGATION_BAR_BACKGROUND": DEEP,
        "MENTION_BACKGROUND": alpha(PINK, 0.12), "MENTION_FOREGROUND": PINK,
    }
    return {k: [v] for k, v in s.items()}


def semantic():
    s = {
        "BACKGROUND_PRIMARY": BG,
        "BACKGROUND_SECONDARY": PANEL,
        "BACKGROUND_SECONDARY_ALT": PANEL2,
        "BACKGROUND_TERTIARY": DEEP,
        "BACKGROUND_ACCENT": BORDER,
        "BACKGROUND_FLOATING": PANEL,
        "BACKGROUND_NESTED_FLOATING": PANEL2,
        "BACKGROUND_MOBILE_PRIMARY": BG,
        "BACKGROUND_MOBILE_SECONDARY": PANEL,
        "BACKGROUND_MODIFIER_HOVER": alpha(LAVENDER, 0.12),
        "BACKGROUND_MODIFIER_ACTIVE": alpha(LAVENDER, 0.20),
        "BACKGROUND_MODIFIER_SELECTED": alpha(LAVENDER, 0.26),
        "BACKGROUND_MODIFIER_ACCENT": alpha(BORDER, 0.6),
        "CHAT_BACKGROUND": BG,
        "CHAT_BORDER": BORDER,
        "CHAT_INPUT_CONTAINER_BACKGROUND": BG,
        "CHANNELTEXTAREA_BACKGROUND": PANEL2,
        "INPUT_BACKGROUND": PANEL2,
        "MODAL_BACKGROUND": BG,
        "MODAL_FOOTER_BACKGROUND": PANEL,
        "ACTIVITY_CARD_BACKGROUND": PANEL2,
        "REDESIGN_ACTIVITY_CARD_BACKGROUND": PANEL2,
        "CARD_PRIMARY_BG": PANEL,
        "CARD_SECONDARY_BG": PANEL2,
        "DEPRECATED_CARD_BG": alpha(PANEL2, 0.6),
        "DEPRECATED_CARD_EDITABLE_BG": alpha(PANEL2, 0.3),
        "DEPRECATED_STORE_BG": BG,
        "DEPRECATED_TEXT_INPUT_BG": PANEL2,
        "DEPRECATED_TEXT_INPUT_PREFIX": TEXT,
        "SPOILER_HIDDEN_BACKGROUND": PANEL2,
        "SPOILER_REVEALED_BACKGROUND": PANEL,
        "FORUM_POST_TAG_BACKGROUND": alpha(PANEL2, 0.9),
        "FORUM_POST_EXTRA_MEDIA_COUNT_CONTAINER_BACKGROUND": alpha(PANEL2, 0.8),
        "DISPLAY_BANNER_OVERFLOW_BACKGROUND": alpha(PANEL2, 0.5),
        "USER_PROFILE_HEADER_OVERFLOW_BACKGROUND": alpha(PANEL2, 0.5),
        "BUG_REPORTER_MODAL_SUBMITTING_BACKGROUND": alpha(BG, 0.6),
        "TEXT_NORMAL": TEXT,
        "TEXT_MUTED": MUTED,
        "TEXT_LINK": SKY,
        "TEXT_BRAND": PINK,
        "TEXT_POSITIVE": OK,
        "TEXT_WARNING": WARN,
        "TEXT_DANGER": DANGER,
        "HEADER_PRIMARY": TEXT,
        "HEADER_SECONDARY": MUTED,
        "CHANNELS_DEFAULT": MUTED,
        "CHANNEL_ICON": MUTED,
        "CHANNEL_TEXT_AREA_PLACEHOLDER": mix(MUTED, BG, 0.3),
        "INPUT_PLACEHOLDER_TEXT": mix(MUTED, BG, 0.3),
        "INTERACTIVE_NORMAL": MUTED,
        "INTERACTIVE_HOVER": TEXT,
        "INTERACTIVE_ACTIVE": "#FFFFFF",
        "INTERACTIVE_MUTED": BORDER,
        "CONTROL_BRAND_FOREGROUND": LAVENDER,
        "CONTROL_BRAND_FOREGROUND_NEW": LAVENDER,
        "MENTION_BACKGROUND": alpha(PINK, 0.12),
        "MENTION_FOREGROUND": PINK,
        "STATUS_POSITIVE": OK,
        "STATUS_POSITIVE_BACKGROUND": OK,
        "STATUS_WARNING": WARN,
        "STATUS_WARNING_BACKGROUND": WARN,
        "STATUS_DANGER": DANGER,
        "STATUS_DANGER_BACKGROUND": DANGER,
        "BUTTON_SECONDARY_BACKGROUND": PANEL2,
        "BUTTON_SECONDARY_BACKGROUND_HOVER": "#453674",
        "BUTTON_SECONDARY_BACKGROUND_ACTIVE": BORDER,
        "BUTTON_SECONDARY_BACKGROUND_DISABLED": PANEL2,
        "BUTTON_OUTLINE_BRAND_BORDER": LAVENDER,
        "BUTTON_OUTLINE_BRAND_BORDER_HOVER": PINK,
        "BUTTON_OUTLINE_BRAND_BORDER_ACTIVE": PINK,
        "BUTTON_OUTLINE_BRAND_BACKGROUND_HOVER": alpha(LAVENDER, 0.2),
        "BUTTON_OUTLINE_BRAND_BACKGROUND_ACTIVE": alpha(PINK, 0.3),
        "BUTTON_OUTLINE_BRAND_TEXT": TEXT,
        "BUTTON_OUTLINE_PRIMARY_BACKGROUND": "#FFFFFF00",
        "BUTTON_OUTLINE_PRIMARY_BACKGROUND_HOVER": PANEL2,
        "BUTTON_OUTLINE_PRIMARY_BACKGROUND_ACTIVE": BORDER,
        "BUTTON_OUTLINE_PRIMARY_BORDER": BORDER,
        "BUTTON_OUTLINE_PRIMARY_BORDER_HOVER": PINK,
        "BUTTON_OUTLINE_PRIMARY_BORDER_ACTIVE": SKY,
        "SCROLLBAR_THIN_THUMB": LAVENDER,
        "SCROLLBAR_AUTO_THUMB": LAVENDER,
        "SCROLLBAR_AUTO_TRACK": "#FFFFFF00",
        "HOME_BACKGROUND": DEEP,
    }
    return {k: [v] for k, v in s.items()}


def raw():
    r = {
        "PRIMARY_100": TEXT,
        "PRIMARY_130": "#ECE6FF",
        "PRIMARY_160": "#DDD3F5",
        "PRIMARY_200": MUTED,
        "PRIMARY_230": "#A99CCB",
        "PRIMARY_300": "#8F82B8",
        "PRIMARY_330": "#7A6CA6",
        "PRIMARY_360": "#665893",
        "PRIMARY_400": BORDER,
        "PRIMARY_430": "#493A73",
        "PRIMARY_460": "#423468",
        "PRIMARY_500": "#3C2F63",
        "PRIMARY_530": PANEL2,
        "PRIMARY_560": "#302556",
        "PRIMARY_600": PANEL,
        "PRIMARY_630": "#231A40",
        "PRIMARY_660": BG,
        "PRIMARY_700": "#17112D",
        "PRIMARY_730": DEEP,
        "PRIMARY_760": "#100C21",
        "PRIMARY_800": "#0D0A1B",
        "PRIMARY_830": "#0A0815",
        "PRIMARY_860": "#07050F",
        "PRIMARY_900": "#040309",
        "RED_400": DANGER,
        "RED_500": "#F2708F",
        "GREEN_360": OK,
        "GREEN_400": "#6FDCA8",
        "YELLOW_300": WARN,
        "BLUE_345": SKY,
        "BLUE_400": SKY,
    }
    r.update(brand_ramp())
    # Escalas nuevas de 1 (claro) a 100 (oscuro): BLURPLE → lavanda, BLUE_NEW → celeste.
    for n in range(1, 101):
        t = n / 100
        for name, color in (("BLURPLE_%d", LAVENDER), ("BLUE_NEW_%d", SKY)):
            r[name % n] = mix("#FFFFFF", color, t * 2) if t <= 0.5 else mix(color, "#0B0717", (t - 0.5) * 2)
    return r


def background():
    """Degradado diagonal como el fondo de FuwaTalk: #2B1A45 → BG → #152743."""
    w, h = 540, 1170
    img = Image.new("RGB", (w, h))
    px = img.load()
    stops = [(0.0, rgb("#4A2052")), (0.5, rgb(BG)), (1.0, rgb("#3A1D4F"))]
    for y in range(h):
        for x in range(w):
            t = (x / w + y / h) / 2
            (t0, c0), (t1, c1) = (stops[0], stops[1]) if t <= 0.5 else (stops[1], stops[2])
            u = (t - t0) / (t1 - t0)
            c = [a + (b - a) * u for a, b in zip(c0, c1)]
            # brillo rosa suave arriba a la derecha
            d = ((x / w - 0.85) ** 2 + (y / h - 0.12) ** 2) ** 0.5
            g = max(0.0, 1 - d / 0.55) ** 2 * 0.28
            px[x, y] = tuple(round(a + (p - a) * g) for a, p in zip(c, rgb(PINK)))
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    background().save(OUT / "background.png", optimize=True)
    # Orden de prioridad: nombres modernos convertidos < nombres antiguos fijados < nombres modernos fijados.
    sem, raw_colors = modern_colors()
    sem.update(semantic())
    sem.update(modern_overrides())
    raw_colors.update(raw())
    theme = {
        "name": "FuwaTalk",
        "description": "Rosa, lavanda y celeste sobre morado noche, con la estética de FuwaTalk VR.",
        "authors": [{"name": "SamyFuwa", "id": "0"}],
        "spec": 2,
        "semanticColors": sem,
        "rawColors": raw_colors,
        "background": {"url": BASE_URL + "background.png", "blur": 0, "alpha": 0.9},
    }
    (OUT / "theme.json").write_text(json.dumps(theme, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print("ok", OUT)


if __name__ == "__main__":
    main()
