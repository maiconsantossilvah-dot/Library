// Bound the scratch planes even on long, continuous webtoon strips. Each tile
// overlaps its neighbours so that words at a boundary have a second chance.
export function tilePlan(width, height, quality, small) {
  const limit = small ? 1_350_000 : 3_200_000;
  const target = quality === "fast" ? 1050 : quality === "fine" ? 2050 : 1550;
  const scale = Math.min(
    2.5,
    (small ? Math.min(target, 1100) : target) / width,
    48000 / height,
  );
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const tile = Math.max(1, Math.min(h, Math.floor(limit / w), 3200));
  const offsets = [0];
  while (offsets.at(-1) + tile < h)
    offsets.push(Math.min(h - tile, offsets.at(-1) + Math.ceil(tile * 0.86)));
  return { w, h, tile, offsets };
}
export function grayscale(bitmap, plan, y, quality) {
  const { w, h, tile } = plan;
  const canvas = new OffscreenCanvas(w, tile);
  const ctx = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: true,
  });
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, tile);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    0,
    (y * bitmap.height) / h,
    bitmap.width,
    (tile * bitmap.height) / h,
    0,
    0,
    w,
    tile,
  );
  const data = ctx.getImageData(0, 0, w, tile).data;
  canvas.width = canvas.height = 1;
  const gray = new Uint8ClampedArray(w * tile);
  for (let p = 0; p < gray.length; p++) {
    const i = p * 4;
    const v = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
    gray[p] = (v - 128) * 1.28 + 128;
  }
  if (quality === "fine") {
    const smooth = gray.slice();
    for (let i = w + 1; i < gray.length - w - 1; i++) {
      smooth[i] =
        (4 * gray[i] + gray[i - 1] + gray[i + 1] + gray[i + w] + gray[i - w]) >>
        3;
    }
    return smooth;
  }
  return gray;
}

export function crop(gray, stride, box, binary) {
  const pad = Math.max(8, Math.round(box.unit * 0.4));
  const width = box.w + 2 * pad,
    height = box.h + 2 * pad;
  const pixels = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < box.h; y++) {
    const start = (box.y + y) * stride + box.x;
    for (let x = 0; x < box.w; x++) {
      const value = box.dark ? 255 - gray[start + x] : gray[start + x];
      pixels[(y + pad) * width + x + pad] = binary
        ? value < 135
          ? 0
          : 255
        : value;
    }
  }
  return { pixels, width, height, pad };
}
