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

test("uses the lettering inside a dark frame or transparent page margin instead of engraving the entire page", async () => {
  for (const frame of ["#111", "transparent"]) {
    const source = createCanvas(360, 180);
    const c = source.getContext("2d");
    c.fillStyle = frame;
    c.fillRect(0, 0, 360, 180);
    c.fillStyle = "white";
    c.fillRect(4, 4, 352, 172);
    c.fillStyle = "#141414";
    c.fillRect(135, 45, 28, 90);
    c.fillRect(197, 45, 28, 90);
    const { shape, png } = await renderTabletopArtwork(source.toBuffer("image/png"));
    assert.equal(shape, "square");
    const rendered = createCanvas(1024, 1024).getContext("2d");
    rendered.drawImage(await loadImage(png), 0, 0);
    assert.ok(rendered.getImageData(370, 445, 1, 1).data[0] > 170);
    const clean = createCanvas(360, 180).getContext("2d");
    clean.fillRect(135, 45, 28, 90);
    clean.fillRect(197, 45, 28, 90);
    assert.ok(png.equals((await renderTabletopArtwork(clean.canvas.toBuffer("image/png"))).png));
  }
});

test("excludes repeating dark wall slats and refuses the empty background", async () => {
  const source = createCanvas(640, 360);
  const c = source.getContext("2d");
  c.fillStyle = "#503021";
  c.fillRect(0, 0, 640, 360);
  c.fillStyle = "black";
  for (let x = 20; x < 640; x += 40) c.fillRect(x, 0, 6, 360);
  await assert.rejects(renderTabletopArtwork(source.toBuffer("image/png")), TabletopArtworkError);
  c.fillStyle = "#fff4dd";
  c.fillRect(230, 120, 180, 120);
  c.fillStyle = "#503021";
  c.fillRect(260, 145, 120, 70);
  const clean = createCanvas(220, 160);
  const ink = clean.getContext("2d");
  ink.fillStyle = "#fff4dd";
  ink.fillRect(20, 20, 180, 120);
  ink.clearRect(50, 45, 120, 70);
  const render = (canvas: typeof source) => renderTabletopArtwork(canvas.toBuffer("image/png"), "warmweiß");
  assert.ok((await render(source)).png.equals((await render(clean)).png));
});

test("keeps overlapping logo elements in two shades of green visible with a single LED", async () => {
  const logo = createCanvas(240, 240);
  const c = logo.getContext("2d");
  c.fillStyle = "#028d44";
  c.fillRect(20, 20, 200, 200);
  c.fillStyle = "#25d657";
  c.fillRect(120, 20, 100, 200);
  const { png } = await renderTabletopArtwork(logo.toBuffer("image/png"));
  const rendered = createCanvas(1024, 1024).getContext("2d");
  rendered.drawImage(await loadImage(png), 0, 0);
  const green = (x: number) => rendered.getImageData(x, 445, 1, 1).data[1];
  assert.ok(green(420) > 105 && green(420) + 35 < green(600));
});

test("keeps tonal detail in a high-contrast badge on a dark opaque background", async () => {
  const logo = createCanvas(240, 240);
  const c = logo.getContext("2d");
  c.fillStyle = "#080808";
  c.fillRect(0, 0, 240, 240);
  c.fillStyle = "#888";
  c.fillRect(20, 20, 200, 200);
  c.fillStyle = "#fff";
  c.fillRect(120, 20, 100, 200);
  c.fillStyle = "#18185a";
  c.fillRect(20, 20, 30, 200);
  const { png } = await renderTabletopArtwork(logo.toBuffer("image/png"), "warmweiß");
  const rendered = createCanvas(1024, 1024).getContext("2d");
  rendered.drawImage(await loadImage(png), 0, 0);
  const red = (x: number) => rendered.getImageData(x, 445, 1, 1).data[0];
  assert.ok(red(420) > 85 && red(420) + 22 < red(600));
});

test("only the explicit source mockup path isolates the lit strokes from a room", async () => {
  const room = createCanvas(400, 240);
  const c = room.getContext("2d");
  const wall = c.createLinearGradient(0, 0, 400, 0);
  wall.addColorStop(0, "#222");
  wall.addColorStop(1, "#777");
  c.fillStyle = wall;
  c.fillRect(0, 0, 400, 240);
  c.fillStyle = "white";
  c.fillRect(40, 220, 320, 20);
  const logo = createCanvas(400, 240);
  const l = logo.getContext("2d");
  l.fillStyle = "#ffad30";
  l.fillRect(80, 85, 15, 70);
  l.fillRect(80, 112, 150, 15);
  l.fillRect(305, 85, 15, 70);
  c.drawImage(logo, 0, 0);
  const source = room.toBuffer("image/png");
  await assert.rejects(renderTabletopArtwork(source), TabletopArtworkError);
  const result = await renderTabletopArtwork(source, "goldgelb", true);
  assert.equal(result.shape, "landscape");
  assert.ok(result.png.equals((await renderTabletopArtwork(logo.toBuffer("image/png"), "goldgelb")).png));
});

test("refuses ambiguous mockups and opaque pages instead of engraving the background", async () => {
  const room = createCanvas(400, 240);
  const c = room.getContext("2d");
  c.fillStyle = "#444";
  c.fillRect(0, 0, 400, 240);
  const check = () => assert.rejects(renderTabletopArtwork(room.toBuffer("image/png"), "", true), TabletopArtworkError);
  await check();
  c.fillStyle = "white";
  c.fillRect(0, 100, 400, 12);
  await check();
  c.fillRect(0, 0, 400, 240);
  c.fillStyle = "black";
  c.fillRect(5, 5, 390, 230);
  await assert.rejects(renderTabletopArtwork(room.toBuffer("image/png")), TabletopArtworkError);
  const page = createCanvas(200, 320);
  const p = page.getContext("2d");
  p.fillStyle = "white";
  p.fillRect(0, 0, 200, 320);
  p.fillStyle = "black";
  p.fillRect(12, 10, 176, 120);
  p.fillRect(12, 300, 85, 8);
  await assert.rejects(renderTabletopArtwork(page.toBuffer("image/png")), TabletopArtworkError);
});
