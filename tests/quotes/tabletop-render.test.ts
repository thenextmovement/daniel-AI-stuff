import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderTabletopArtwork, TabletopArtworkError } from "../../src/lib/ops/tabletop-render";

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
  const blank = await loadImage(await readFile("public/ops/tabletop/square.webp"));
  const rendered = createCanvas(1024, 1024).getContext("2d");
  const reference = createCanvas(1024, 1024).getContext("2d");
  rendered.drawImage(image, 0, 0);
  reference.drawImage(blank, 0, 0);
  for (const [x, y] of [[512, 462], [30, 30]]) {
    assert.deepEqual(rendered.getImageData(x, y, 1, 1).data, reference.getImageData(x, y, 1, 1).data);
  }
  assert.ok(rendered.getImageData(310, 340, 1, 1).data[0] > reference.getImageData(310, 340, 1, 1).data[0] + 35);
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

test("uses the dominant logo hue for the engraving, acrylic edge, and LED slot", async () => {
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
  for (const [x, y] of [[315, 340], [490, 410], [512, 124], [512, 790]]) {
    const [red, green, blue] = rendered.getImageData(x, y, 1, 1).data;
    assert.ok(red > 145 && red > green + 35 && green > blue + 15, `orange illumination at ${x},${y}`);
  }
  const [red, green, blue] = rendered.getImageData(512, 560, 1, 1).data;
  assert.ok(red - blue < 15 && red < 85 && green < 85, "the engraved hole stays clear");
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
