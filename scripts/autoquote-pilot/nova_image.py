"""Measure the bright diffuser core of the fixed, front-facing ice-blue NOVA pilot."""
import base64
import io
from statistics import median

from PIL import Image


def measure(encoded):
    raw = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "JPEG" or image.size != (1024, 1024):
            raise ValueError("Expected 1024px NOVA JPEG")
        pixels = image.convert("RGB").load()

    def diffuser(x, y):
        r, g, b = pixels[x, y]
        return r >= 155 and g >= 220 and b >= 220 and max(r, g, b) - min(r, g, b) <= 100

    bright = [(x, y) for y in range(220, 800) for x in range(35, 989) if diffuser(x, y)]
    if not 1200 <= len(bright) <= 27000:
        raise ValueError("NOVA diffuser could not be separated from the background")
    xs = sorted(x for x, _ in bright)
    ys = sorted(y for _, y in bright)
    margin = max(1, len(xs) // 200)
    left, right = xs[margin], xs[-margin]
    top, bottom = ys[margin], ys[-margin]
    span = right - left
    if not 550 <= span <= 920 or not 0.23 <= (bottom - top) / span <= 0.40:
        raise ValueError("NOVA geometry is not measurable front-on")

    samples = []
    for y in range(top + 30, bottom - 30, 12):
        start = None
        for x in range(max(35, left - 12), min(right - 10, left + int(span * 0.57))):
            if diffuser(x, y):
                if start is None:
                    start = x
            elif start is not None:
                width = x - start
                if 2 <= width <= 15:
                    center = (start + x - 1) // 2
                    if diffuser(center, y - 10) and diffuser(center, y + 10):
                        samples.append(width)
                start = None
    if len(samples) < 20:
        raise ValueError("Too few straight diffuser sections to measure")
    width = median(samples)
    return {"sign_width_px": span, "diffuser_width_px": width, "samples": len(samples),
            "approximate_flex_width_mm": round(1200 * width / span, 1)}
