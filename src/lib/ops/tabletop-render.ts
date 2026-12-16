import sharp from "sharp";
import { renderPdfPagesToPng } from "./arrival-labels/pdf";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";

export const MAX_TABLETOP_ARTWORK_BYTES = 8 * 1024 * 1024;

export class TabletopArtworkError extends Error {}

type Shape = "landscape" | "square" | "round";
type Rgb = readonly [number, number, number];

const warmWhite: Rgb = [244, 234, 216];
const engravingPadding = 24;

// Same 1448 × 1086 product photographs and acrylic contours as the configurator.
const plates = {
  landscape: { x: 724, y: 499, width: 650, height: 350 },
  square: { x: 723.5, y: 472, width: 410, height: 410 },
  round: { x: 720, y: 444, width: 410, height: 410 },
};

const lights = new Map<string, Rgb>([
  ["goldgelb", [255, 190, 33]], ["zitronengelb", [255, 246, 40]], ["lemonyellow", [255, 246, 40]],
  ["4000k", [255, 255, 248]], ["6000k", [211, 235, 255]], ["6500k", [211, 235, 255]],
  ["warmweiss", warmWhite], ["warmwhite", warmWhite], ["3000k", warmWhite], ["2700k", warmWhite],
  ["weiss", [255, 255, 255]], ["white", [255, 255, 255]], ["neutralweiss", [255, 255, 248]],
  ["kaltweiss", [211, 235, 255]], ["coolwhite", [211, 235, 255]], ["coldwhite", [211, 235, 255]],
  ["grun", [48, 255, 135]], ["gruen", [48, 255, 135]], ["green", [48, 255, 135]], ["hellgruen", [150, 255, 65]],
  ["rot", [255, 35, 38]], ["red", [255, 35, 38]], ["orange", [255, 101, 28]],
  ["blau", [52, 120, 255]], ["blue", [52, 120, 255]], ["dunkelblau", [45, 70, 255]],
  ["eisblau", [99, 234, 255]], ["hellblau", [99, 234, 255]], ["iceblue", [99, 234, 255]],
  ["tuerkis", [41, 255, 229]], ["turquoise", [41, 255, 229]], ["cyan", [41, 255, 255]],
  ["gelb", [255, 224, 25]], ["yellow", [255, 224, 25]], ["gold", [255, 193, 47]],
  ["pink", [255, 49, 162]], ["rosa", [255, 135, 192]], ["magenta", [255, 32, 217]],
  ["lila", [180, 107, 255]], ["violett", [180, 107, 255]], ["purple", [180, 107, 255]],
]);

function requestedLight(value: string) {
  const name = value.trim().normalize("NFC").toLowerCase().replace(/ß/g, "ss").replace(/ü/g, "ue")
    .replace(/[ -]/g, "").replace(/^(warmweiss|kaltweiss|neutralweiss|warmwhite|coolwhite)\(\d{4}k\)$/, "$1");
  if (!/^#[a-f0-9]{6}$/.test(name)) return lights.get(name);
  const channels = [1, 3, 5].map(i => parseInt(name.slice(i, i + 2), 16));
  const peak = Math.max(...channels);
  if (!peak) return warmWhite;
  return channels.map(c => Math.round(255 * c / peak)) as [number, number, number];
}

async function decodeOriginal(bytes: Buffer) {
  try {
    if (bytes.toString("ascii", 0, 5) === "%PDF-") {
      [bytes] = await renderPdfPagesToPng(bytes, 3, 1, 2400);
    }
    const input = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" });
    const meta = await input.metadata();
    if (!["png", "jpeg", "webp", "svg"].includes(meta.format ?? "") || (meta.pages ?? 1) !== 1) {
      throw new TabletopArtworkError("Bitte eine einzelne PNG-, JPEG-, WebP-, SVG- oder PDF-Grafik verwenden.");
    }
    if (meta.format === "svg" && /<!ENTITY|<script\b|<foreignObject\b|<image\b|@import|href\s*=\s*["'](?!#)|url\(\s*["']?(?!["']?#)/i.test(bytes.toString("utf8"))) {
      throw new TabletopArtworkError("Bitte eine eigenständige SVG-Vektorgrafik verwenden.");
    }
    return await input.autoOrient().resize(2400, 2400, {
      fit: "inside", withoutEnlargement: meta.format !== "svg",
    }).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  } catch (error) {
    if (error instanceof TabletopArtworkError) throw error;
    throw new TabletopArtworkError("Originalgrafik nicht lesbar oder keine einzelne geeignete Seite.");
  }
}

// Adjacent shades vote for the same hue. A single LED uses one dominant colour.
function hueBucket(red: number, green: number, blue: number, maximum: number, chroma: number) {
  const hue = maximum === red
    ? (green - blue) / chroma
    : maximum === green
      ? 2 + (blue - red) / chroma
      : 4 + (red - green) / chroma;
  return (Math.round(hue * 2) + 12) % 12;
}

// A source mockup may contain a room, a backing plate or a supplier drawing.
// Only isolate centred, high-contrast lettering. Never engrave the whole image.
function mockupMask(data: Buffer, width: number, height: number) {
  const reject = () => { throw new TabletopArtworkError("Ausgangsmockup nicht eindeutig. Bitte freigestelltes Logo prüfen."); };
  const peaks: number[] = [];
  let whiteCore = 0;
  for (let i = 0; i < data.length; i += 4 * 31) {
    if (data[i + 3] < 245) reject();
    if (Math.min(data[i], data[i + 1], data[i + 2]) > 155) whiteCore++;
    peaks.push(Math.max(data[i], data[i + 1], data[i + 2]));
  }
  peaks.sort((a, b) => a - b);
  const background = peaks[Math.floor(peaks.length / 2)];
  const bright = background < 175;
  const cutoff = bright ? 224 : 111;
  // Ignore edge furniture only across a clear gap. Never slice through a stroke.
  const rows = new Uint32Array(height), cols = new Uint32Array(width);
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % width, y = Math.floor(i / 4 / width);
    const peak = Math.max(data[i], data[i + 1], data[i + 2]);
    // On a lit red tube the red channel clips even outside the stroke.
    const redGlow = whiteCore > peaks.length * .01 && data[i] > cutoff && Math.max(data[i + 1], data[i + 2]) < 100;
    const signal = bright ? (redGlow ? Math.max(data[i + 1], data[i + 2]) - 60 : peak - cutoff) : cutoff - peak;
    data[i + 3] = Math.min(255, Math.max(0, signal * 13));
    if (data[i + 3] && x > width * .04 && x < width * .96) rows[y]++;
  }
  function margin(lines: Uint32Array, end: boolean): number {
    let gap = 0;
    let best = -1, longest = lines.length * .035;
    for (let j = 0; j < lines.length * .36; j++) {
      const i = end ? lines.length - 1 - j : j;
      gap = lines[i] ? 0 : gap + 1;
      if (gap > longest) {
        best = i;
        if (lines === cols) longest = gap;
      }
    }
    return best < 0 ? reject() : best;
  }
  const y0 = margin(rows, false), y1 = margin(rows, true);
  for (let y = y0; y <= y1; y++) {
    for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) cols[x]++;
  }
  const x0 = margin(cols, false), x1 = margin(cols, true);
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const x = (i / 4) % width, y = Math.floor(i / 4 / width);
    if (x < x0 || x > x1 || y < y0 || y > y1) { data[i + 3] = 0; continue; }
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
    count++;
  }
  const w = right - left + 1, h = bottom - top + 1;
  if (left < width * .045 || right >= width * .955 || top < height * .045 || bottom >= height * .955
    || w < width * .32 || h < height * .055 || count < width * height * .004
    || count > w * h * .55 || count < w * h * .045
    || Math.abs((right + left) / width - 1) > .19 || Math.abs((top + bottom) / height - 1) > .26) reject();
  // Dark lettering or scene details immediately under a bright mark would
  // disappear from the engraving. Require review instead of dropping them.
  if (bright) {
    const end = Math.min(height, bottom + 1 + Math.ceil(h / 4));
    let dark = 0;
    for (let y = bottom + 1; y < end; y++) {
      for (let x = left; x <= right; x++) {
        const i = (y * width + x) * 4;
        if (Math.max(data[i], data[i + 1], data[i + 2]) < background * .55) dark++;
      }
    }
    if (dark > w * (end - bottom - 1) * .02) reject();
  }
}

async function extractArtwork(bytes: Buffer, requested: string, fromMockup: boolean) {
  const { data: pixels, info: { width, height } } = await decodeOriginal(bytes);
  if (fromMockup) mockupMask(pixels, width, height);
  const at = (x: number, y: number) => (y * width + x) * 4;
  const sampleBorder = (dx: number, dy: number) => {
    const samples: number[] = [];
    for (let x = dx; x < width - dx; x += Math.max(1, Math.floor(width / 64))) {
      samples.push(at(x, dy), at(x, height - 1 - dy));
    }
    for (let y = dy; y < height - dy; y += Math.max(1, Math.floor(height / 64))) {
      samples.push(at(dx, y), at(width - 1 - dx, y));
    }
    return samples;
  };

  let border = sampleBorder(0, 0);
  // A thin transparent SVG margin or a dark frame around light artwork is
  // not the background behind the lettering. Check all four inner edges.
  const lightPaper = (i: number) => pixels[i + 3] > 240 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >= 195;
  const inner = sampleBorder(Math.floor(width * .06), Math.floor(height * .06));
  const frameSamples = border.filter(i => pixels[i + 3] < 32 || Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 65);
  const framed = frameSamples.length >= border.length * .72
    && inner.filter(lightPaper).length >= inner.length * .97;
  let leftEdge = 0, topEdge = 0, rightEdge = width - 1, bottomEdge = height - 1;
  if (framed) {
    const cx = Math.floor(width / 2), cy = Math.floor(height / 2);
    while (leftEdge < width * .06 && !lightPaper(at(leftEdge, cy))) leftEdge++;
    while (rightEdge > width * .94 && !lightPaper(at(rightEdge, cy))) rightEdge--;
    while (topEdge < height * .06 && !lightPaper(at(cx, topEdge))) topEdge++;
    while (bottomEdge > height * .94 && !lightPaper(at(cx, bottomEdge))) bottomEdge--;
    border = inner;
  }

  // A cropped logo can cross a border. JPEG noise is common even on plain backgrounds.
  const transparent = border.filter(i => pixels[i + 3] < 32).length >= border.length * .18;
  const median = (channel: number) => border.map(i => pixels[i + channel]).sort((a,b) => a-b)[Math.floor(border.length / 2)];
  const bg = [median(0), median(1), median(2)];
  const distance = (i: number) => Math.max(Math.abs(pixels[i] - bg[0]), Math.abs(pixels[i + 1] - bg[1]), Math.abs(pixels[i + 2] - bg[2]));
  if (!transparent && border.filter(i => pixels[i + 3] > 240 && distance(i) < 24).length < border.length * .72) {
    throw new TabletopArtworkError("Kein eindeutig abgrenzbarer Logohintergrund. Bitte Original prüfen.");
  }
  // Repeated slats crossing both margins are part of the room. Keep
  // only the luminous strokes if both margins are dark and separated.
  const whiteLevel = (i: number) => Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
  const striped = !transparent && !framed && Math.max(...bg) < 120 && inner.every(i => whiteLevel(i) < 145)
    && Array.from({ length: 64 }, (_, k) => {
      const x = Math.floor(k * width / 64), y = Math.floor(height * .05);
      return distance(at(x, y)) > 40 && distance(at(x, height - 1 - y)) > 40;
    }).filter((hit, k, row) => hit && !row[k - 1]).length >= 10;
  const matte = (i: number) => {
    if (transparent) return pixels[i + 3];
    if (striped) return Math.max(0, Math.min(255, (whiteLevel(i) - 145) * 4));
    return Math.min(255, Math.max(0, distance(i) - (framed ? 26 : 13)) * 1.65) * pixels[i + 3] / 255;
  };

  const hues = Array.from({ length: 12 }, () => ({ count: 0, red: 0, green: 0, blue: 0 }));
  const luminance = (i: number) => Math.round(.2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2]);
  const tones = new Uint32Array(256);
  // Midtones on dark photos already have reduced opacity from the matte.
  const darkBackground = !transparent && Math.max(...bg) < 40;
  let solidPixels = 0;
  let fullRows = 0;
  let foregroundCount = 0;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = topEdge; y <= bottomEdge; y++) {
    const before = foregroundCount;
    for (let x = leftEdge; x <= rightEdge; x++) {
      const offset = (y * width + x) * 4;
      const opacity = matte(offset);
      if (opacity <= 15) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (opacity >= (darkBackground ? 80 : 240)) {
        tones[luminance(offset)]++;
        solidPixels++;
      }
      if (opacity < 80 || pixels[offset + 3] < 160) continue;
      foregroundCount++;
      const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
      const maximum = Math.max(red, green, blue);
      const chroma = maximum - Math.min(red, green, blue);
      if (chroma < 42 || chroma < maximum * .30) continue;
      const hue = hues[hueBucket(red, green, blue, maximum, chroma)];
      hue.count++;
      hue.red += red;
      hue.green += green;
      hue.blue += blue;
    }
    if (foregroundCount - before > width * .75) fullRows++;
  }

  const dominant = hues.reduce((largest, current) => current.count > largest.count ? current : largest);
  if (striped && (solidPixels < width * height * .002 || foregroundCount > width * height * .35)) {
    throw new TabletopArtworkError("Leuchtendes Motiv nicht eindeutig vom Hintergrund trennbar. Bitte Original prüfen.");
  }

  // Ignore stray chromatic pixels from compression in monochrome artwork.
  let brandLight = requestedLight(requested);
  if (!brandLight && dominant.count >= Math.max(4, foregroundCount * .015)) {
    const peak = Math.max(dominant.red, dominant.green, dominant.blue);
    const illuminated = (channel: number) => Math.round(32 + 223 * channel / peak);
    brandLight = [illuminated(dominant.red), illuminated(dominant.green), illuminated(dominant.blue)];
  }
  // Frosted engraving scatters a brighter, softer version of the rim light.
  const engravingLight = brandLight?.map(channel => channel + (255 - channel) * .19) ?? warmWhite;

  // Ignore antialiased edges and isolated specks when measuring contrast inside transparent artwork.
  const percentile = (fraction: number) => {
    let count = 0;
    for (let i = 0; i < tones.length; i++) {
      count += tones[i];
      if (count > solidPixels * fraction) return i;
    }
    return 0;
  };
  const low = percentile(.01);
  const range = percentile(.99) - low;
  const logoWidth = right - left + 1;
  const logoHeight = bottom - top + 1;
  if (logoWidth < 2 || logoHeight < 2) throw new TabletopArtworkError("In der Originalgrafik wurde kein Motiv gefunden.");
  // Reject an opaque page or a tall screenshot with a nearly full-width
  // photograph above the text. Both otherwise produce a solid engraved block.
  if (!transparent && (foregroundCount > width * height * .85 ||
      (height > width && logoHeight > height * .90 && fullRows > height * .25))) {
    throw new TabletopArtworkError("Kein freigestelltes Motiv. Bitte Originalgrafik prüfen.");
  }
  // Filled badges need strong internal contrast. On sparse multicolour logos,
  // retain a softer tonal separation so darker lettering stays illuminated.
  const filled = transparent && solidPixels >= logoWidth * logoHeight * .5;
  const detailed = filled && range >= 64;
  const darkBadge = darkBackground && range > 160 && foregroundCount > width * height * .35;
  const dominantIndex = hues.indexOf(dominant);
  const substantialColour = foregroundCount * .10;
  const multicolour = range >= 14 && dominant.count >= substantialColour && hues.some((hue, index) => {
    const gap = Math.abs(index - dominantIndex);
    return Math.min(gap, hues.length - gap) >= 2 && hue.count >= substantialColour;
  });
  const softGlow = detailed || multicolour || darkBadge || (filled && range >= 48);
  const detail = (i: number) => {
    if (!softGlow) return 1;
    const level = Math.min(1, Math.max(0, (luminance(i) - low) / range));
    if (darkBadge) return .24 + .76 * Math.sqrt(level);
    return detailed ? .08 + .92 * level ** 1.3 : .62 + .38 * level;
  };
  const extraction = createCanvas(logoWidth + 2 * engravingPadding, logoHeight + 2 * engravingPadding);
  const extractionContext = extraction.getContext("2d");
  const engraving = extractionContext.createImageData(logoWidth, logoHeight);
  for (let y = 0; y < logoHeight; y++) {
    for (let x = 0; x < logoWidth; x++) {
      const offset = (y * logoWidth + x) * 4;
      const sourceIndex = ((top + y) * width + left + x) * 4;
      const tone = detail(sourceIndex);
      const opacity = matte(sourceIndex) * tone;
      // Vary light scattering while keeping the original exterior and cutouts clear.
      const grain = ((Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263)) >>> 18) % 12;
      const lightFalloff = Math.round(42 * (1 - y / logoHeight));
      const light = (1 - (grain + lightFalloff) / 255) * (.48 + .52 * tone);
      engraving.data[offset] = engravingLight[0] * light;
      engraving.data[offset + 1] = engravingLight[1] * light;
      engraving.data[offset + 2] = engravingLight[2] * light;
      engraving.data[offset + 3] = opacity < 10 ? 0 : opacity;
    }
  }
  extractionContext.putImageData(engraving, engravingPadding, engravingPadding);

  const ratio = logoWidth / logoHeight;
  // Classify the original silhouette independently of the brightness of its outer ring.
  const hasCircularOutline = () => {
    if (ratio < .94 || ratio > 1.06) return false;
    for (let sample = 0; sample < 16; sample++) {
      const angle = sample * Math.PI / 8;
      let edgeFound = false;
      for (let radius = .43; radius <= .49; radius += .01) {
        const x = Math.round((.5 + Math.cos(angle) * radius) * (logoWidth - 1));
        const y = Math.round((.5 + Math.sin(angle) * radius) * (logoHeight - 1));
        if (matte(((top + y) * width + left + x) * 4) > 127) edgeFound = true;
      }
      if (!edgeFound) return false;
    }
    return [top, bottom].every(y => [left, right].every(x => matte((y * width + x) * 4) < 16));
  };

  const shape: Shape = ratio >= 1.35 ? "landscape" : hasCircularOutline() ? "round" : "square";
  return { extraction, shape, brandLight, softGlow, logoWidth, logoHeight };
}

function lightAcrylic(ctx: SKRSContext2D, shape: Shape, light: Rgb) {
  const tint = (alpha: number) => `rgba(${light.join(",")},${alpha})`;
  function reflection(x: number, y: number, rx: number, ry: number, intensity: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, tint(intensity));
    gradient.addColorStop(1, tint(0));
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  ctx.save();
  ctx.globalCompositeOperation = "screen";
  reflection(550, 995, 49, 132, .17);
  reflection(886, 995, 44, 131, .13);
  reflection(720, 958, 219, 44, .08);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(720, 725, 187, 32, 0, 0, Math.PI * 2);
  ctx.clip();
  reflection(720, 724, 194, 32, .56);
  ctx.restore();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  if (shape === "round") {
    ctx.moveTo(619, 719);
    ctx.lineTo(619, 701);
    ctx.ellipse(720, 444, 275.5, 276.5, 0, 1.946, Math.PI * 2 + 1.218);
    ctx.lineTo(815, 719);
  } else {
    const [left, top, right, bottom] = shape === "landscape" ? [341, 285, 1108, 716] : [475, 226, 972, 718];
    ctx.moveTo(599, bottom);
    ctx.arcTo(left, bottom, left, top, 18);
    ctx.arcTo(left, top, right, top, 18);
    ctx.arcTo(right, top, right, bottom, 18);
    ctx.arcTo(right, bottom, left, bottom, 18);
    ctx.lineTo(839, bottom);
  }
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // The slot lights the acrylic from below, with only a faint rim reflection.
  const rim = ctx.createLinearGradient(0, 170, 0, 720);
  rim.addColorStop(0, tint(.03));
  rim.addColorStop(.55, tint(.09));
  rim.addColorStop(1, tint(.34));
  ctx.shadowColor = tint(.22);
  ctx.shadowBlur = 4;
  ctx.lineWidth = 2;
  ctx.strokeStyle = rim;
  ctx.stroke();
  ctx.save();
  ctx.clip();
  const wash = ctx.createLinearGradient(0, 590, 0, 720);
  wash.addColorStop(0, tint(0));
  wash.addColorStop(1, tint(.15));
  ctx.fillStyle = wash;
  ctx.fillRect(0, 590, 1448, 135);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(shape === "round" ? 619 : 599, 718);
  ctx.lineTo(shape === "round" ? 815 : 839, 718);
  ctx.shadowBlur = 10;
  ctx.strokeStyle = tint(.94);
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

export async function renderTabletopArtwork(bytes: Buffer, requested = "", fromMockup = false) {
  if (!bytes.length || bytes.length > MAX_TABLETOP_ARTWORK_BYTES) {
    throw new TabletopArtworkError("Die Originalgrafik fehlt oder ist größer als 8 MB.");
  }
  const { extraction, shape, brandLight, softGlow, logoWidth, logoHeight } = await extractArtwork(bytes, requested, fromMockup);
  const template = await loadImage(await readFile(join(process.cwd(), "public", "ops", "tabletop", shape + ".webp")));
  // Centre-crop without stretching the device. Preserve the existing square PNG contract.
  const output = createCanvas(1024, 1024);
  const ctx = output.getContext("2d");
  ctx.scale(1024 / template.height, 1024 / template.height);
  ctx.translate((template.height - template.width) / 2, 0);
  ctx.drawImage(template, 0, 0);
  ctx.fillStyle = "rgba(7,6,6,.17)";
  ctx.fillRect(0, 0, template.width, template.height);
  const plate = plates[shape];
  const light = brandLight ?? warmWhite;
  lightAcrylic(ctx, shape, light);
  const scale = Math.min(plate.width / logoWidth, plate.height / logoHeight);
  const width = extraction.width * scale;
  const height = extraction.height * scale;
  ctx.shadowColor = `rgba(${light.join(",")},${softGlow ? .72 : 1})`;
  for (const [blur, alpha] of [[18, .34], [6, .98]]) {
    ctx.shadowBlur = blur;
    ctx.globalAlpha = alpha;
    ctx.drawImage(extraction, plate.x - width / 2, plate.y - height / 2, width, height);
  }
  return { png: await output.encode("png"), shape, light };
}
