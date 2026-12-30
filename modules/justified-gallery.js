const gap = 6;
const target = 205;

// Greedy rows choose the side of the target height with the smaller error.
// The final row stays at its natural height when it cannot fill the width.
export function justifiedRows(ratios, width) {
  const rows = [];
  let start = 0, top = 0, total = 0;
  const heightFor = (sum, count) => (width - gap * (count - 1)) / sum;
  function add(end, height) {
    rows.push({ start, end, top, height });
    top += height + gap;
    start = end;
    total = 0;
  }
  for (let i = 0; i < ratios.length; i++) {
    const ratio = ratios[i];
    const count = i - start + 1;
    const height = heightFor(total + ratio, count);
    if (height > target) {
      total += ratio;
    } else if (
      count > 1 &&
      heightFor(total, count - 1) - target < target - height
    ) {
      add(i, heightFor(total, count - 1));
      total = ratio;
      if (width / total <= target) add(i + 1, width / total);
    } else {
      add(i + 1, height);
    }
  }
  if (total) add(ratios.length, Math.min(target, heightFor(total, ratios.length - start)));
  return rows;
}

function rowAt(rows, offset) {
  let low = 0, high = rows.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (rows[mid].top + rows[mid].height + gap > offset) high = mid;
    else low = mid + 1;
  }
  return low;
}

export function artworkRatio(file) {
  const width = Number(file.width || file.mediaWidth);
  const height = Number(file.height || file.mediaHeight);
  return width > 0 && height > 0 && Number.isFinite(width / height)
    ? width / height : 0;
}

const bounded = (ratio) => Math.max(0.16, Math.min(6, ratio || 1));

export function mountJustifiedGallery(container, items, {
  viewport, renderCard, hydrate, learned,
}) {
  const cards = new Map();
  const ids = new Map(items.map((file, index) => [file.id, index]));
  const ratios = items.map((file) => bounded(artworkRatio(file) || learned.get(file.id)));
  let rows = [], width = 0, frame = 0, reflow = false;
  const offset = () => viewport.getBoundingClientRect().top -
    container.getBoundingClientRect().top;

  function layout() {
    const oldRows = rows;
    const currentOffset = offset();
    const oldRow = oldRows.length && currentOffset >= 0
      ? oldRows[rowAt(oldRows, currentOffset)] : null;
    width = Math.max(1, container.clientWidth);
    rows = justifiedRows(ratios, width);
    const last = rows.at(-1);
    container.style.height = last ? `${last.top + last.height}px` : "";
    if (oldRow) {
      const next = rows.find((row) => row.end > oldRow.start);
      if (next) viewport.scrollTop += next.top - oldRow.top;
    }
  }

  function update() {
    frame = 0;
    if (reflow || container.clientWidth !== width) layout();
    reflow = false;
    if (!rows.length) return;
    const y = offset();
    const from = rowAt(rows, y - 650);
    const to = rowAt(rows, y + viewport.clientHeight + 650);
    const focused = document.activeElement?.closest("[data-artwork-id]");
    const wanted = [];
    const pinned = new Set();
    for (const [index, card] of cards) {
      if (card === focused || card.matches(".is-dragging, .menu-open")) pinned.add(index);
    }
    const shown = new Set();
    const appendRow = (row) => {
      let left = 0;
      for (let i = row.start; i < row.end; i++) {
        const cardWidth = row.height * ratios[i];
        if (!shown.has(i)) wanted.push({ i, left, row, cardWidth });
        shown.add(i);
        left += cardWidth + gap;
      }
    };
    for (let i = from; i <= to; i++) appendRow(rows[i]);
    for (const index of pinned) {
      if (shown.has(index)) continue;
      const row = rows.find(({ end }) => end > index);
      if (row) appendRow(row);
    }
    for (const [index, card] of cards) {
      if (shown.has(index)) continue;
      card.remove();
      cards.delete(index);
    }
    wanted.sort((a, b) => a.i - b.i);
    let next = container.firstElementChild;
    for (const { i, left, row, cardWidth } of wanted) {
      let card = cards.get(i);
      const fresh = !card;
      if (fresh) {
        card = renderCard(items[i]);
        cards.set(i, card);
      }
      card.style.left = `${left}px`;
      card.style.top = `${row.top}px`;
      card.style.width = `${cardWidth}px`;
      card.style.height = `${row.height}px`;
      if (card !== next) container.insertBefore(card, next);
      next = card.nextElementSibling;
      if (fresh) hydrate(card);
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  function learn(event) {
    const image = event.target;
    if (!image.matches(".file-thumb img") || !image.naturalHeight) return;
    const id = image.closest("[data-artwork-id]")?.dataset.artworkId;
    const index = ids.get(id);
    if (index === undefined || artworkRatio(items[index])) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    if (!ratio || Math.abs(bounded(ratio) - ratios[index]) < 0.015) return;
    learned.set(id, ratio);
    if (learned.size > 3000) learned.delete(learned.keys().next().value);
    ratios[index] = bounded(ratio);
    reflow = true;
    schedule();
  }

  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
  resize?.observe(container);
  resize?.observe(viewport);
  viewport.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  container.addEventListener("load", learn, true);
  update();
  return () => {
    cancelAnimationFrame(frame);
    resize?.disconnect();
    viewport.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    container.removeEventListener("load", learn, true);
    container.style.removeProperty("height");
    cards.clear();
  };
}
