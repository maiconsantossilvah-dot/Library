import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyImage,
  imageReadingWidth,
  readingPreferences,
} from "../modules/image-reader.js";

test("tiras de 1:5 a 1:50 aproveitam a largura sem obedecer ao limite de altura", () => {
  for (const ratio of [5, 10, 25, 50, 80]) {
    const options = {
      width: 900,
      height: 900 * ratio,
      spaceX: 720,
      spaceY: 520,
      limit: 620,
    };
    assert.equal(classifyImage(options.width, options.height), "strip");
    assert.equal(imageReadingWidth({ ...options, fit: "auto" }), 620);
    assert.equal(imageReadingWidth({ ...options, fit: "continuous" }), 620);
    assert.equal(imageReadingWidth({ ...options, fit: "screen" }), 520 / ratio);
    assert.equal(imageReadingWidth({ ...options, fit: "original" }), 900);
  }
});

test("imagens convencionais cabem na tela e os ajustes por eixo são independentes", () => {
  const options = {
    width: 800,
    height: 1600,
    spaceX: 600,
    spaceY: 500,
    limit: 1000,
  };
  assert.equal(imageReadingWidth({ ...options, fit: "auto" }), 250);
  assert.equal(imageReadingWidth({ ...options, fit: "width" }), 600);
  assert.equal(
    imageReadingWidth({ ...options, fit: "auto", threshold: 2 }),
    600,
  );
  assert.equal(
    imageReadingWidth({ ...options, height: 400, fit: "height" }),
    800,
  );
  assert.equal(classifyImage(800, 800), "square");
  assert.equal(classifyImage(800, 400), "landscape");
  assert.equal(classifyImage(800, 1000), "portrait");
});

test("precedência das preferências é arquivo, pasta, proporção e global", () => {
  const file = { id: "page", folderId: "chapter" };
  const dimensions = { width: 100, height: 1000 };
  const saved = {
    global: { fit: "screen", threshold: 8, width: 960 },
    "category:strip": { fit: "continuous" },
    "folder:chapter": { width: 660 },
    "file:page": { width: 400, fit: "height" },
  };
  assert.deepEqual(readingPreferences(file, dimensions, {}, saved), {
    fit: "height",
    width: 400,
    threshold: 8,
  });
  assert.deepEqual(
    readingPreferences({ ...file, id: "sibling" }, dimensions, {}, saved),
    {
      fit: "continuous",
      width: 660,
      threshold: 8,
    },
  );
  assert.deepEqual(
    readingPreferences({ id: "other" }, { width: 200, height: 300 }, {}, saved),
    {
      fit: "screen",
      width: 960,
      threshold: 8,
    },
  );
});
