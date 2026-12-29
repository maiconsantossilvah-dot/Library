// Flood-fill the two polarities independently. Discard frames, outlines and
// large illustrations before grouping candidate glyphs into dialogue regions.
function glyphs(gray, w, h, dark, asian) {
  const mask = new Uint8Array(gray.length);
  for (let i = 0; i < mask.length; i++)
    mask[i] = dark ? gray[i] > 165 : gray[i] < 105;
  const stack = new Int32Array(mask.length);
  const max = Math.max(64, w * 0.17),
    min = Math.max(3, w / 360);
  const result = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let count = 1,
      x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    mask[i] = 0;
    stack[0] = i;
    for (let j = 0; j < count; j++) {
      const p = stack[j],
        x = p % w,
        y = (p / w) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      if (x && mask[p - 1]) {
        mask[p - 1] = 0;
        stack[count++] = p - 1;
      }
      if (x < w - 1 && mask[p + 1]) {
        mask[p + 1] = 0;
        stack[count++] = p + 1;
      }
      if (y && mask[p - w]) {
        mask[p - w] = 0;
        stack[count++] = p - w;
      }
      if (y < h - 1 && mask[p + w]) {
        mask[p + w] = 0;
        stack[count++] = p + w;
      }
    }
    const width = x1 - x0 + 1,
      height = y1 - y0 + 1,
      size = Math.max(width, height);
    if (
      size > max ||
      size < min ||
      count < min * min * 0.8 ||
      count < width * height * 0.065 ||
      size > Math.min(width, height) * 12
    )
      continue;
    // Counters inside a printed letter usually don't have a surrounding
    // background of their own polarity. Sample outside the component.
    let contrast = 0;
    const margin = Math.max(3, Math.round(size * 0.32));
    for (const x of [x0 - margin, x1 + margin, (x0 + x1) >> 1]) {
      for (const y of [y0 - margin, y1 + margin, (y0 + y1) >> 1]) {
        if (
          x >= 0 &&
          x < w &&
          y >= 0 &&
          y < h &&
          (dark ? gray[y * w + x] < 100 : gray[y * w + x] > 160)
        )
          contrast++;
      }
    }
    if (contrast < 4) continue;
    result.push({ x0, x1, y0, y1, size: asian ? size : height, count });
    if (result.length >= 6000) break;
  }
  return result;
}

function groups(items, asian) {
  // Sweep along the y-axis. Merge pieces of a glyph, then words and lines
  // whose spacing is consistent with the local font size.
  const parents = items.map((_, i) => i);
  function root(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  items.forEach((a, i) => {
    for (let j = i - 1; j >= 0 && j >= i - 350; j--) {
      const b = items[j];
      const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
      const dy = Math.max(a.y0 - b.y1, 0);
      const unit = Math.max(a.size, b.size);
      if (
        dx > (asian ? 0.78 : 0.86) * unit ||
        dy > (asian ? 0.79 : 0.75) * unit
      )
        continue;
      if (dx && dy && Math.hypot(dx, dy) > 0.46 * unit) continue;
      if (Math.min(a.size, b.size) < 0.29 * unit && dx + dy > 0.46 * unit)
        continue;
      parents[root(j)] = root(i);
    }
  });
  const sets = new Map();
  items.forEach((a, i) => {
    const key = root(i);
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(a);
  });
  return [...sets.values()];
}
function gaps(items, start, end) {
  const sorted = [...items].sort((a, b) => a[start] - b[start]);
  let right = -1,
    count = 0;
  for (const item of sorted) {
    if (right >= 0 && item[start] > right + 2) count++;
    right = Math.max(item[end], right);
  }
  return count;
}

export function detect(gray, w, h, source) {
  const asian = source !== "en";
  const columns = asian && source !== "ko";
  const boxes = [];
  for (const dark of [false, true]) {
    for (const set of groups(glyphs(gray, w, h, dark, asian), asian)) {
      if (set.length < 2) continue;
      const sizes = set.map((r) => r.size).sort((a, b) => a - b);
      const unit = sizes[Math.floor(sizes.length * 0.8)];
      const x = Math.min(...set.map((r) => r.x0)),
        y = Math.min(...set.map((r) => r.y0));
      const width = Math.max(...set.map((r) => r.x1)) - x + 1,
        height = Math.max(...set.map((r) => r.y1)) - y + 1;
      const ink = set.reduce((s, r) => s + r.count, 0) / (width * height);
      if (
        unit < Math.max(7, w / 180) ||
        Math.max(width, height) < unit * 1.22 ||
        ink < 0.035 ||
        ink > 0.82 ||
        width * height > w * h * 0.76
      )
        continue;
      const vertical =
        columns &&
        (height > width * 1.26 ||
          (height > width * 0.75 &&
            gaps(set, "x0", "x1") > gaps(set, "y0", "y1") &&
            width < unit * 4));
      boxes.push({ x, y, w: width, h: height, unit, dark, vertical });
    }
  }
  for (const a of boxes) {
    if (!a.w) continue;
    for (const b of boxes) {
      if (!b.w || a === b || a.dark !== b.dark || a.vertical !== b.vertical)
        continue;
      const gap = a.vertical
        ? Math.max(a.x - b.x - b.w, b.x - a.x - a.w)
        : Math.max(a.y - b.y - b.h, b.y - a.y - a.h);
      const cross = a.vertical
        ? Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
        : Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      if (
        gap < 0 ||
        gap > 1.16 * Math.max(a.unit, b.unit) ||
        cross < Math.max(a.unit, b.unit) ||
        Math.min(a.unit, b.unit) < 0.55 * Math.max(a.unit, b.unit)
      )
        continue;
      const left = Math.min(a.x, b.x),
        top = Math.min(a.y, b.y);
      a.w = Math.max(a.x + a.w, b.x + b.w) - left;
      a.h = Math.max(a.y + a.h, b.y + b.h) - top;
      a.x = left;
      a.y = top;
      b.w = 0;
    }
  }
  return boxes
    .filter(
      (a) =>
        a.w &&
        !boxes.some(
          (b) =>
            b.w &&
            b.dark !== a.dark &&
            b.unit > 2 * a.unit &&
            overlap(a, b) > 0.8,
        ),
    )
    .sort((a, b) => b.unit - a.unit)
    .slice(0, 72);
}

export function script(text) {
  const n = (re) => (text.match(re) || []).length;
  if (n(/[ぁ-ヿ]/gu)) return "ja";
  if (n(/\p{Script=Hangul}/gu)) return "ko";
  // Both variants share a translator. Only choose traditional OCR when
  // common distinguishing characters are present.
  if (
    n(
      /[嗎謝這來為個們說時還會麼國裡讓對開關見聽發後東長過無麼車頭愛學實話門風書現從點樣經當請讀問記]/gu,
    )
  )
    return "zh-Hant";
  if (n(/\p{Script=Han}/gu)) return "zh-Hans";
  if (n(/[a-z]/gi) >= 3) return "en";
  return null;
}
export function languageEvidence(text) {
  const count = (pattern) => (text.match(pattern) || []).length;
  const kana = count(/[ぁ-ヿ]/gu);
  const hangul = count(/\p{Script=Hangul}/gu);
  const han = count(/\p{Script=Han}/gu);
  const latin = count(/\p{Script=Latin}/gu);
  if (kana || hangul) {
    if (Math.min(kana, hangul) * 2 >= Math.max(kana, hangul)) return null;
    const score = Math.max(kana, hangul);
    return { language: kana > hangul ? "ja" : "ko", score };
  }
  if (han) {
    const simplified = count(
      /[这说们吗让过谢国个门风书开关听车读问实话对给没边发长点为]/gu,
    );
    const traditional = count(
      /[這說們嗎讓過謝國個門風書開關聽車讀問實話對給沒邊發長點為]/gu,
    );
    if (Math.abs(simplified - traditional) < 2) return null;
    return {
      language: simplified > traditional ? "zh-Hans" : "zh-Hant",
      score: Math.max(simplified, traditional),
    };
  }
  return latin >= 3 ? { language: "en", score: Math.min(latin, 12) } : null;
}

export function detectSource(regions, hint, allowMixed = false) {
  const readable = regions.filter((r) => !r.uncertain);
  const votes = new Map();
  for (const { text } of readable) {
    const evidence = languageEvidence(text);
    if (evidence) {
      const { language, score } = evidence;
      votes.set(language, (votes.get(language) || 0) + score);
    }
  }
  const [[first = "", score = 0] = [], [, second = 0] = []] = [...votes].sort(
    (a, b) => b[1] - a[1],
  );
  if (
    !first &&
    ["ja", "zh-Hans", "zh-Hant"].includes(hint) &&
    readable.some(({ text }) => /\p{Script=Han}/u.test(text))
  )
    return hint;
  if (!first || (second > score * 0.6 && !(allowMixed && second >= 3)))
    throw Error("Idioma incerto. Selecione a origem manualmente.");
  return first;
}

export function mergeDetectedLanguages(primary, candidates, source) {
  const extra = candidates.flatMap((region) => {
    if (
      region.uncertain ||
      primary.some((other) => !other.uncertain && overlap(other, region) > 0.52)
    )
      return [];
    const evidence = languageEvidence(region.text);
    return evidence && evidence.score >= 3 && evidence.language !== source
      ? [{ ...region, source: evidence.language }]
      : [];
  });
  const retained = primary.filter((region) =>
    !region.uncertain || !extra.some((other) => overlap(region, other) > 0.52)
  );
  return ordered([...retained, ...extra], source);
}

export function overlap(a, b) {
  const dx = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const dy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (dx * dy) / Math.min(a.w * a.h, b.w * b.h);
}
export function recognizedLines(blocks) {
  const lines = blocks
    .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    .map((line) => {
      const { x0, x1, y0, y1 } = line.bbox;
      return { ...line, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    });
  // In vertical mode the recognizer can report a portion of the same
  // column twice, once as a much less confident spurious line.
  return lines.filter(
    (line) =>
      line.confidence >= 55 ||
      !lines.some(
        (other) =>
          other.confidence > line.confidence + 20 && overlap(line, other) > 0.7,
      ),
  );
}
export function ordered(regions, source) {
  const unique = [];
  const complete = regions.filter((r) => !r.edge);
  const candidates = regions.filter(
    (r) =>
      !r.edge ||
      !complete.some(
        (other) =>
          other.text.length > r.text.length &&
          other.text.includes(r.text) &&
          overlap(other, r) > 0.52,
      ),
  );
  for (const r of candidates.sort(
    (a, b) => b.confidence - a.confidence || b.text.length - a.text.length,
  )) {
    if (!unique.some((a) => overlap(a, r) > 0.52)) unique.push(r);
  }
  const rtl = source === "ja" || source.startsWith("zh");
  const result = [];
  unique.sort((a, b) => a.y - b.y);
  while (unique.length) {
    const top = unique.shift(),
      row = [top];
    while (unique.length && unique[0].y < top.y + top.h * 0.5)
      row.push(unique.shift());
    result.push(...row.sort((a, b) => (rtl ? b.x - a.x : a.x - b.x)));
  }
  return result;
}
