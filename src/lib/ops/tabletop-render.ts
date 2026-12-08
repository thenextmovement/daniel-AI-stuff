import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";

export const MAX_TABLETOP_ARTWORK_BYTES = 8 * 1024 * 1024;

export class TabletopArtworkError extends Error {}

type Shape = "landscape" | "square" | "round";

const plates = {
  landscape: { centerY: 479, width: 595, height: 314 },
  square: { centerY: 462, width: 521, height: 515 },
  round: { centerY: 462, width: 478, height: 472 },
} satisfies Record<Shape, { centerY: number; width: number; height: number }>;

function inputFormat(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  throw new TabletopArtworkError("PNG, JPEG oder WebP als Originalgrafik erforderlich.");
}

const brightness = (pixels: Uint8ClampedArray, index: number) =>
  .2126 * pixels[index] + .7152 * pixels[index + 1] + .0722 * pixels[index + 2];

async function extractArtwork(bytes: Buffer) {
  inputFormat(bytes);
  const image = await loadImage(bytes).catch(() => {
    throw new TabletopArtworkError("Die Originalgrafik ist nicht lesbar.");
  });
  const { width, height } = image;
  if (width < 2 || height < 2 || width * height > 16_000_000) {
    throw new TabletopArtworkError("Die Originalgrafik hat ungültige Abmessungen.");
  }

  const source = createCanvas(width, height);
  const ctx = source.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const border: number[] = [];
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 64))) {
    border.push(x * 4, ((height - 1) * width + x) * 4);
  }
  for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 64))) {
    border.push(y * width * 4, (y * width + width - 1) * 4);
  }

  const mode = border.every((offset) => pixels[offset + 3] < 32)
    ? "transparent"
    : border.every((offset) => pixels[offset + 3] > 245 && brightness(pixels, offset) > 246)
      ? "light"
      : border.every((offset) => pixels[offset + 3] > 245 && brightness(pixels, offset) < 9)
        ? "dark"
        : null;
  if (!mode) {
    // Tight transparent logos can touch the edge; opaque photos and mockups stay excluded.
    const corners = [0, (width - 1) * 4, (height - 1) * width * 4, (height * width - 1) * 4];
    if (!corners.every((offset) => pixels[offset + 3] < 32)) {
      throw new TabletopArtworkError("Die Originalgrafik braucht einen transparenten oder einfarbig schwarzen oder weißen Hintergrund.");
    }
  }

  const matte = mode === "transparent" || mode === null
    ? (offset: number) => pixels[offset + 3]
    : mode === "light"
      ? (offset: number) => 255 - brightness(pixels, offset)
      : (offset: number) => brightness(pixels, offset);

  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (matte(offset) <= 15) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }

  const logoWidth = right - left + 1;
  const logoHeight = bottom - top + 1;
  if (logoWidth < 2 || logoHeight < 2) throw new TabletopArtworkError("In der Originalgrafik wurde kein Motiv gefunden.");
  const extraction = createCanvas(logoWidth, logoHeight);
  const extractionContext = extraction.getContext("2d");
  const engraving = extractionContext.createImageData(logoWidth, logoHeight);
  for (let y = 0; y < logoHeight; y++) {
    for (let x = 0; x < logoWidth; x++) {
      const offset = (y * logoWidth + x) * 4;
      const opacity = matte(((top + y) * width + left + x) * 4);
      // Vary the scattering within the etched area without altering the source alpha mask.
      const grain = ((Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263)) >>> 18) % 12;
      const lightFalloff = Math.round(14 * (1 - y / logoHeight));
      engraving.data[offset] = 244 - grain - lightFalloff;
      engraving.data[offset + 1] = 234 - grain - lightFalloff;
      engraving.data[offset + 2] = 216 - grain - lightFalloff;
      engraving.data[offset + 3] = opacity < 10 ? 0 : opacity;
    }
  }
  extractionContext.putImageData(engraving, 0, 0);

  const ratio = logoWidth / logoHeight;
  const hasCircularOutline = () => {
    if (ratio < .94 || ratio > 1.06) return false;
    for (let sample = 0; sample < 16; sample++) {
      const angle = sample * Math.PI / 8;
      let edgeFound = false;
      for (let radius = .43; radius <= .49; radius += .01) {
        const x = Math.round((.5 + Math.cos(angle) * radius) * (logoWidth - 1));
        const y = Math.round((.5 + Math.sin(angle) * radius) * (logoHeight - 1));
        if (engraving.data[(y * logoWidth + x) * 4 + 3] > 127) edgeFound = true;
      }
      if (!edgeFound) return false;
    }
    const corners = [0, (logoWidth - 1) * 4, (logoHeight - 1) * logoWidth * 4, (logoHeight * logoWidth - 1) * 4];
    return corners.every((offset) => engraving.data[offset + 3] < 16);
  };

  const shape: Shape = ratio >= 1.35 ? "landscape" : hasCircularOutline() ? "round" : "square";
  return { extraction, shape };
}

export async function renderTabletopArtwork(bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_TABLETOP_ARTWORK_BYTES) {
    throw new TabletopArtworkError("Die Originalgrafik fehlt oder ist größer als 8 MB.");
  }
  const { extraction, shape } = await extractArtwork(bytes);
  const template = await loadImage(await readFile(join(process.cwd(), "public", "ops", "tabletop", shape + ".webp")));
  const output = createCanvas(template.width, template.height);
  const ctx = output.getContext("2d");
  ctx.drawImage(template, 0, 0);
  const plate = plates[shape];
  const scale = Math.min(plate.width / extraction.width, plate.height / extraction.height);
  const width = extraction.width * scale;
  const height = extraction.height * scale;
  ctx.globalAlpha = .83;
  ctx.drawImage(extraction, (template.width - width) / 2, plate.centerY - height / 2, width, height);
  return { png: await output.encode("png"), shape };
}
