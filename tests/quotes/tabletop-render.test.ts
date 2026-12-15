import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, rgb } from "pdf-lib";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderTabletopArtwork, TabletopArtworkError } from "../../src/lib/ops/tabletop-render";

async function squareReference() {
  const blank = await loadImage(await readFile("public/ops/tabletop/square.webp"));
  const reference = createCanvas(1024, 1024).getContext("2d");
  reference.scale(1024 / blank.height, 1024 / blank.height);
  reference.translate((blank.height - blank.width) / 2, 0);
  reference.drawImage(blank, 0, 0);
  reference.fillStyle = "rgba(7,6,6,.17)";
  reference.fillRect(0, 0, blank.width, blank.height);
  return reference;
}

test("uses the source mask, preserving the clear hole and the clear acrylic outside it", async () => {
  const logo = createCanvas(240, 240);
  const ctx = logo.getContext("2d");
  ctx.fillRect(30, 30, 180, 180);
  ctx.clearRect(90, 90, 60, 60);
  const source = logo.toBuffer("image/png");
  const result = await renderTabletopArtwork(source);
  assert.equal(result.shape, "square");
  assert.deepEqual(result.png, (await renderTabletopArtwork(source)).png);

  const image = await loadImage(result.png);
  const rendered = createCanvas(1024, 1024).getContext("2d");
  const reference = await squareReference();
  rendered.drawImage(image, 0, 0);
  for (const [x, y] of [[512, 445], [30, 30]]) {
    assert.deepEqual(rendered.getImageData(x, y, 1, 1).data, reference.getImageData(x, y, 1, 1).data);
  }
  assert.ok(rendered.getImageData(350, 340, 1, 1).data[0] > reference.getImageData(350, 340, 1, 1).data[0] + 35);
});

test("fits monochrome landscape art and round transparent art to the appropriate plates", async () => {
  const wide = createCanvas(200, 125);
  const ctx = wide.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 200, 125);
  ctx.fillStyle = "black";
  ctx.fillRect(20, 45, 160, 35);
  assert.equal((await renderTabletopArtwork(wide.toBuffer("image/jpeg"))).shape, "landscape");

  const round = createCanvas(200, 200);
  const roundCtx = round.getContext("2d");
  roundCtx.beginPath();
  roundCtx.arc(100, 100, 80, 0, Math.PI * 2);
  roundCtx.fill();
  assert.equal((await renderTabletopArtwork(round.toBuffer("image/png"))).shape, "round");
});

test("rejects images without a usable original graphic", async () => {
  const photo = createCanvas(40, 40);
  const photoCtx = photo.getContext("2d");
  photoCtx.fillStyle = "#675f49";
  photoCtx.fillRect(0, 0, 40, 40);
  await assert.rejects(renderTabletopArtwork(photo.toBuffer("image/png")), TabletopArtworkError);
  await assert.rejects(renderTabletopArtwork(Buffer.from("invalid file")), TabletopArtworkError);
  const blank = createCanvas(40, 40);
  await assert.rejects(renderTabletopArtwork(blank.toBuffer("image/png")), TabletopArtworkError);
});

test("uses the dominant logo hue for the engraving and LED slot with a restrained rim", async () => {
  const logo = createCanvas(240, 240);
  const source = logo.getContext("2d");
  source.fillStyle = "#ff4f00";
  source.fillRect(30, 30, 180, 180);
  source.fillStyle = "#243cff";
  source.fillRect(90, 90, 36, 36);
  source.clearRect(98, 137, 54, 45);

  const { png } = await renderTabletopArtwork(logo.toBuffer("image/png"));
  const rendered = createCanvas(1024, 1024).getContext("2d");
  rendered.drawImage(await loadImage(png), 0, 0);
  for (const [x, y] of [[350, 340], [490, 410], [512, 677]]) {
    const [red, green, blue] = rendered.getImageData(x, y, 1, 1).data;
    assert.ok(red > 145 && red > green + 35 && green > blue + 15, `orange illumination at ${x},${y}`);
  }
  const blank = await squareReference();
  const rim = rendered.getImageData(512, 213, 1, 1).data;
  const blankRim = blank.getImageData(512, 213, 1, 1).data;
  assert.ok(rim.every((v, i) => Math.abs(v - blankRim[i]) <= 35), "the top rim remains a reflection");
  const hole = rendered.getImageData(512, 529, 1, 1).data;
  const background = blank.getImageData(512, 529, 1, 1).data;
  assert.ok(hole.every((v, i) => Math.abs(v - background[i]) <= 3), "only faint reflected light in the engraved hole");
});

test("bright saturated artwork on white still produces a readable engraving", async () => {
  const logo = createCanvas(180, 140);
  const source = logo.getContext("2d");
  source.fillStyle = "white";
  source.fillRect(0, 0, 180, 140);
  source.fillStyle = "#ffed00";
  source.fillRect(20, 45, 140, 50);
  const { png } = await renderTabletopArtwork(logo.toBuffer("image/png"));
  const rendered = createCanvas(1024, 1024).getContext("2d");
  rendered.drawImage(await loadImage(png), 0, 0);
  const [red, green, blue] = rendered.getImageData(512, 479, 1, 1).data;
  assert.ok(red > 150 && green > 140 && blue < 85);
});

test("uses one explicit light in preference to the artwork, and warm white for monochrome", async () => {
  const svg = (color: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <path d="M10 10H90V90H10Z" fill="${color}"/></svg>`);
  const red = svg("#f00");
  const result = await renderTabletopArtwork(red, "Grün");
  assert.deepEqual(result.light, [48, 255, 135]);
  const ctx = createCanvas(1024, 1024).getContext("2d");
  ctx.drawImage(await loadImage(result.png), 0, 0);
  for (const y of [445, 677]) {
    const [r, g, b] = ctx.getImageData(512, y, 1, 1).data;
    assert.ok(g > r + 50 && g > b + 30);
  }
  assert.deepEqual((await renderTabletopArtwork(red, "Rot + Blau")).light, [255, 32, 32]);
  assert.deepEqual((await renderTabletopArtwork(svg("black"))).light, [244, 234, 216]);
  assert.deepEqual((await renderTabletopArtwork(red, "#0000FF")).light, [0, 0, 255]);
  await assert.rejects(renderTabletopArtwork(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><image href="https://example.invalid/a.png"/></svg>')), TabletopArtworkError);
});

test("supports a single logo PDF and refuses ambiguous multi-page documents", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([180, 90]).drawRectangle({ x: 10, y: 20, width: 160, height: 50, color: rgb(0, 0, 1) });
  const result = await renderTabletopArtwork(Buffer.from(await pdf.save()));
  assert.equal(result.shape, "landscape");
  assert.ok(result.light[2] > result.light[0] + 100);
  pdf.addPage();
  await assert.rejects(renderTabletopArtwork(Buffer.from(await pdf.save())), TabletopArtworkError);
});

test("tolerates JPEG noise, a coloured background and tightly cropped transparent artwork", async () => {
  const logo = createCanvas(360, 180);
  const c = logo.getContext("2d");
  c.fillStyle = "#203948";
  c.fillRect(0, 0, 360, 180);
  c.fillStyle = "#11a751";
  c.fillRect(44, 44, 280, 100);
  c.fillRect(0, 0, 10, 10);
  const image = await renderTabletopArtwork(logo.toBuffer("image/jpeg"));
  assert.ok(image.light[1] > image.light[0] + 80);
  c.clearRect(0, 0, 360, 180);
  c.fillRect(0, 0, 250, 180);
  c.clearRect(10, 50, 180, 80);
  assert.equal((await renderTabletopArtwork(logo.toBuffer("image/png"))).shape, "landscape");
});

test("keeps tonal detail inside an opaque badge with transparent surroundings and a dark rim", async () => {
  const logo = createCanvas(240, 240);
  const c = logo.getContext("2d");
  c.fillStyle = "#191919";
  c.beginPath();
  c.arc(120, 120, 100, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#f8eddc";
  c.beginPath();
  c.arc(120, 120, 73, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#927a57";
  c.fillRect(100, 65, 40, 110);
  c.fillStyle = "#191919";
  c.fillRect(60, 90, 35, 60);

  const result = await renderTabletopArtwork(logo.toBuffer("image/png"), "kalt-weiß");
  assert.equal(result.shape, "round");
  assert.deepEqual(result.light, [211, 235, 255]);
  const ctx = createCanvas(1024, 1024).getContext("2d");
  ctx.drawImage(await loadImage(result.png), 0, 0);
  // Three equally opaque patches must produce distinct intensities in one LED colour.
  const blue = (x: number) => ctx.getImageData(x, 419, 1, 1).data[2];
  assert.ok(blue(428) + 25 < blue(508));
  assert.ok(blue(508) + 40 < blue(590));
});

test("keeps detached light and dark lettering illuminated on a transparent background", async () => {
  const logo = createCanvas(200, 200);
  const c = logo.getContext("2d");
  c.fillStyle = "black";
  c.fillRect(20, 20, 30, 160);
  c.fillStyle = "white";
  c.fillRect(150, 20, 30, 160);
  const { png } = await renderTabletopArtwork(logo.toBuffer("image/png"), "kalt-weiß");
  const ctx = createCanvas(1024, 1024).getContext("2d");
  ctx.drawImage(await loadImage(png), 0, 0);
  for (const x of [355, 669]) assert.ok(ctx.getImageData(x, 445, 1, 1).data[2] > 170);
});

test("preserves tonal separation in sparse red and navy artwork using one LED colour", async () => {
  const logo = createCanvas(540, 180);
  const c = logo.getContext("2d");
  c.fillStyle = "#d12548";
  c.fillRect(40, 64, 105, 52);
  c.fillStyle = "#24334e";
  c.fillRect(166, 64, 330, 16);
  c.fillRect(166, 101, 260, 15);

  const result = await renderTabletopArtwork(logo.toBuffer("image/png"));
  const rendered = createCanvas(1024, 1024).getContext("2d");
  rendered.drawImage(await loadImage(result.png), 0, 0);
  const emblem = rendered.getImageData(281, 451, 1, 1).data;
  const wordmark = rendered.getImageData(605, 451, 1, 1).data;
  assert.equal(result.shape, "landscape");
  assert.ok(emblem[2] > wordmark[2] + 30);
  assert.ok(wordmark[2] > 115 && wordmark[2] > wordmark[0] + 25);
});
