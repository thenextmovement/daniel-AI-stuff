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
