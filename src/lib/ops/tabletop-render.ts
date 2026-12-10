import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";

export const MAX_TABLETOP_ARTWORK_BYTES = 8 * 1024 * 1024;

export class TabletopArtworkError extends Error {}

type Shape = "landscape" | "square" | "round";
type Rgb = readonly [number, number, number];

const warmWhite: Rgb = [244, 234, 216];

const plates = {
  landscape: { centerY: 479, width: 595, height: 314, slotY: 678, rimWidth: 776, rimHeight: 416 },
  square: { centerY: 462, width: 521, height: 515, slotY: 790, rimWidth: 684, rimHeight: 676 },
  round: { centerY: 462, width: 478, height: 472, slotY: 790, rimWidth: 684, rimHeight: 676 },
};

function inputFormat(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  throw new TabletopArtworkError("PNG, JPEG oder WebP als Originalgrafik erforderlich.");
}

const brightness = (pixels: Uint8ClampedArray, index: number) =>
  .2126 * pixels[index] + .7152 * pixels[index + 1] + .0722 * pixels[index + 2];

// Adjacent shades vote for the same hue. A single LED uses one dominant colour.
function hueBucket(red: number, green: number, blue: number, maximum: number, chroma: number) {
  const hue = maximum === red
    ? (green - blue) / chroma
    : maximum === green
      ? 2 + (blue - red) / chroma
      : 4 + (red - green) / chroma;
  return (Math.round(hue * 2) + 12) % 12;
}

async function extractArtwork(bytes: Buffer) {
  inputFormat(bytes);
  const image = await loadImage(bytes).catch(() => {
    throw new TabletopArtworkError("Die Originalgrafik ist nicht lesbar.");
  });
  const sourcePixels = image.width * image.height;
  if (image.width < 2 || image.height < 2 || sourcePixels > 20_000_000) {
    throw new TabletopArtworkError("Die Originalgrafik hat ungültige Abmessungen.");
  }

  // Large email artwork can be processed at a bounded working size.
  const scale = sourcePixels > 16_000_000 ? 2048 / Math.max(image.width, image.height) : 1;
  const width = Math.max(2, Math.round(image.width * scale));
  const height = Math.max(2, Math.round(image.height * scale));
  const source = createCanvas(width, height);
  const ctx = source.getContext("2d");
  ctx.drawImage(image, 0, 0, width, height);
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

  const matte = (offset: number) => {
    if (mode === "transparent" || mode === null) return pixels[offset + 3];
    const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
    return mode === "light" ? 255 - Math.min(red, green, blue) : Math.max(red, green, blue);
  };

  const hues = Array.from({ length: 12 }, () => ({ count: 0, red: 0, green: 0, blue: 0 }));
  let foregroundCount = 0;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const opacity = matte(offset);
      if (opacity <= 15) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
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
  }

  const dominant = hues.reduce((largest, current) => current.count > largest.count ? current : largest);
  // Ignore stray chromatic pixels from compression in monochrome artwork.
  let brandLight: Rgb | undefined;
  if (dominant.count >= Math.max(4, foregroundCount * .015)) {
    const peak = Math.max(dominant.red, dominant.green, dominant.blue);
    const illuminated = (channel: number) => Math.round(32 + 223 * channel / peak);
    brandLight = [illuminated(dominant.red), illuminated(dominant.green), illuminated(dominant.blue)];
  }
  // Frosted engraving scatters a brighter, softer version of the rim light.
  const engravingLight = brandLight?.map(channel => channel + (255 - channel) * .17) ?? warmWhite;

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
      const lightFalloff = Math.round(42 * (1 - y / logoHeight));
      const light = 1 - (grain + lightFalloff) / 255;
      engraving.data[offset] = engravingLight[0] * light;
      engraving.data[offset + 1] = engravingLight[1] * light;
      engraving.data[offset + 2] = engravingLight[2] * light;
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
  return { extraction, shape, brandLight };
}

function tintLedSlot(ctx: SKRSContext2D, slotY: number, light: Rgb) {
  const left = 308, top = slotY - 16;
  const slot = ctx.getImageData(left, top, 408, 40);
  for (let offset = 0; offset < slot.data.length; offset += 4) {
    const luminance = brightness(slot.data, offset);
    // Tint the existing illuminated slot and its reflections, preserving the black housing.
    const influence = Math.min(1, Math.max(0, (luminance - 91) / 100));
    const intensity = Math.min(1, .34 + luminance / 285);
    for (let channel = 0; channel < 3; channel++) {
      slot.data[offset + channel] = slot.data[offset + channel] * (1 - influence) + light[channel] * intensity * influence;
    }
  }
  ctx.putImageData(slot, left, top);
}

function lightAcrylic(ctx: SKRSContext2D, shape: Shape, light: Rgb) {
  const { centerY, rimWidth, rimHeight, slotY } = plates[shape];
  const centerX = ctx.canvas.width / 2;
  const left = centerX - rimWidth / 2;
  const top = centerY - rimHeight / 2;
  const rgb = light.join(", ");
  const tint = (alpha: number) => `rgba(${rgb}, ${alpha})`;

  ctx.save();
  ctx.beginPath();
  if (shape === "round") {
    ctx.ellipse(centerX, centerY, rimWidth / 2, rimHeight / 2, 0, 0, 2 * Math.PI);
  } else {
    ctx.roundRect(left, top, rimWidth, rimHeight, 27);
  }

  ctx.save();
  ctx.clip();
  const wash = ctx.createLinearGradient(0, slotY - 112, 0, slotY);
  wash.addColorStop(0, tint(0));
  wash.addColorStop(1, tint(.14));
  ctx.fillStyle = wash;
  ctx.fillRect(left, slotY - 112, rimWidth, 120);
  ctx.restore();

  // Light escapes from the polished edge most strongly close to the LED.
  const rim = ctx.createLinearGradient(0, top, 0, slotY);
  rim.addColorStop(0, tint(.62));
  rim.addColorStop(1, tint(.95));
  ctx.strokeStyle = rim;
  ctx.lineWidth = 2;
  ctx.shadowColor = tint(.6);
  ctx.shadowBlur = 7;
  ctx.stroke();
  ctx.restore();
}

export async function renderTabletopArtwork(bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_TABLETOP_ARTWORK_BYTES) {
    throw new TabletopArtworkError("Die Originalgrafik fehlt oder ist größer als 8 MB.");
  }
  const { extraction, shape, brandLight } = await extractArtwork(bytes);
  const template = await loadImage(await readFile(join(process.cwd(), "public", "ops", "tabletop", shape + ".webp")));
  const output = createCanvas(template.width, template.height);
  const ctx = output.getContext("2d");
  ctx.drawImage(template, 0, 0);
  const plate = plates[shape];
  if (brandLight) tintLedSlot(ctx, plate.slotY, brandLight);
  const light = brandLight ?? warmWhite;
  lightAcrylic(ctx, shape, light);
  const scale = Math.min(plate.width / extraction.width, plate.height / extraction.height);
  const width = extraction.width * scale;
  const height = extraction.height * scale;
  ctx.shadowColor = `rgba(${light.join(", ")}, .55)`;
  ctx.shadowBlur = 6;
  ctx.globalAlpha = .91;
  ctx.drawImage(extraction, (template.width - width) / 2, plate.centerY - height / 2, width, height);
  return { png: await output.encode("png"), shape };
}
