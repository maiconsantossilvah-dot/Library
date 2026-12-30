import { icon } from "./icons.js";

export function installLibraryPanes(host, scrollArea, api) {
  const original = host.querySelector(".library-pane");
  const separator = host.querySelector('[role="separator"]');
  const blueprint = original.cloneNode(true);
  blueprint.removeAttribute("id");
  blueprint
    .querySelectorAll("[id]")
    .forEach((element) => element.removeAttribute("id"));
  let draggedElement;
  let ratio = 50;
  let split = false;
  const appliedScroll = new WeakMap();
  const panes = [register(original)];

  function register(element) {
    const part = (name) => element.querySelector(`[data-pane-part="${name}"]`);
    const pane = {
      element,
      grid: part("grid"),
      folders: part("folders"),
      folderGrid: part("folder-grid"),
      folderCount: part("folder-count"),
      folderLabel: part("folder-label"),
      artistIntro: part("artist-intro"),
      shelfPagination: part("shelf-pagination"),
      shelfFirst: part("shelf-first"),
      shelfPrevious: part("shelf-previous"),
      shelfNext: part("shelf-next"),
      shelfLast: part("shelf-last"),
      shelfPageStatus: part("shelf-page"),
      shelfPage: 1,
      shelfPageCount: 1,
      heading: part("heading"),
      empty: part("empty"),
      emptyTitle: part("empty-title"),
      emptySub: part("empty-sub"),
      emptyActions: part("empty-actions"),
      more: part("more"),
      caption: part("caption"),
      focusLabel: part("focus-label"),
      back: part("back"),
      forward: part("forward"),
      up: part("up"),
    };
    const activate = () => {
      if (pane.tab && !element.inert) api.activate(pane.tab.id);
    };
    element.addEventListener("focusin", activate);
    element.addEventListener("click", activate, true);
    element.addEventListener("contextmenu", activate, true);
    element.addEventListener("dragstart", activate, true);
    element.addEventListener("dragover", (event) => {
      if (!pane.tab || !api.isItemDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      element.classList.add("drop-target");
    });
    element.addEventListener("dragleave", (event) => {
      if (!element.contains(event.relatedTarget))
        element.classList.remove("drop-target");
    });
    element.addEventListener("drop", (event) => {
      if (!pane.tab || !api.isItemDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      element.classList.remove("drop-target");
      api.drop(event, pane.tab.id);
    });
    element.addEventListener("scroll", () => {
      if (split && !element.inert && pane.tab) recordScroll(pane, element);
    });
    pane.more.onclick = () => {
      if (pane.tab) api.more(pane.tab);
    };
    const changeShelfPage = (page) => {
      if (pane.tab && !pane.shelfPagination.hidden)
        api.shelfPage(pane.tab, page);
    };
    pane.shelfFirst.onclick = () => changeShelfPage(1);
    pane.shelfPrevious.onclick = () => changeShelfPage(pane.shelfPage - 1);
    pane.shelfNext.onclick = () => changeShelfPage(pane.shelfPage + 1);
    pane.shelfLast.onclick = () => changeShelfPage(pane.shelfPageCount);
    pane.back.onclick = () => api.navigate("back", pane.tab);
    pane.forward.onclick = () => api.navigate("forward", pane.tab);
    pane.up.onclick = () => api.navigate("up", pane.tab);

    if ("IntersectionObserver" in window) {
      pane.observer = new window.IntersectionObserver(
        ([entry]) => {
          if (
            entry?.isIntersecting &&
            !element.inert &&
            pane.tab &&
            pane.more.style.display !== "none"
          )
            api.more(pane.tab);
        },
        { rootMargin: "500px 0px" },
      );
    }
    return pane;
  }

  function get(id) {
    return panes.find((pane) => pane.tab?.id === id && !pane.element.inert);
  }

  const scroller = (pane) => (split ? pane.element : scrollArea);
  scrollArea.addEventListener("scroll", () => {
    const pane = panes.find(({ element, tab }) => tab && !element.inert);
    if (!split && pane && !host.closest("[hidden]"))
      recordScroll(pane, scrollArea);
  });

  function recordScroll(pane, target) {
    if (appliedScroll.get(target) === target.scrollTop) return;
    appliedScroll.delete(target);
    api.scroll(pane.tab, target.scrollTop);
  }

  function restorePosition(pane) {
    const target = scroller(pane);
    target.scrollTop = pane.tab.scrollTop;
    // The partial catalog can clamp this offset until the files are loaded.
    appliedScroll.set(target, target.scrollTop);
  }

  function capture() {
    if (host.closest("[hidden]")) return;
    for (const pane of panes) {
      if (pane.tab && !pane.element.inert) recordScroll(pane, scroller(pane));
    }
  }

  function release(pane) {
    pane.dispose?.();
    pane.dispose = null;
    pane.observer?.disconnect();
    pane.tab = null;
    pane.files = null;
    pane.contentFileCount = null;
    pane.grid.replaceChildren();
    pane.folderGrid.replaceChildren();
    pane.artistIntro.replaceChildren();
    pane.artistIntro.hidden = true;
    delete pane.element.dataset.artistRole;
    pane.element.classList.remove("drop-target", "is-active");
    pane.element.inert = true;
    pane.element.hidden = true;
  }

  function updateNavigation(pane, activeId) {
    const tab = pane.tab;
    const { path, segments } = api.location(tab.folderId);
    const captionKey = JSON.stringify(segments);
    if (pane.captionKey !== captionKey) {
      pane.captionKey = captionKey;
      pane.caption.title = path;
      pane.caption.replaceChildren(...segments.map((segment, index) => {
        const current = index === segments.length - 1;
        const entry = document.createElement(current ? "span" : "button");
        entry.textContent = segment.name;
        if (current) entry.setAttribute("aria-current", "page");
        else {
          entry.type = "button";
          entry.onclick = () => {
            api.navigate("open", pane.tab, segment.id);
            pane.caption.focus({ preventScroll: true });
          };
        }
        return entry;
      }));
    }
    pane.element.setAttribute("aria-label", path);
    const active = tab.id === activeId;
    pane.element.classList.toggle("is-active", active);
    const indicator = active ? "Em foco"
      : pane.element.dataset.position === "0" ? "Painel esquerdo" : "Painel direito";
    if (pane.focusLabel.textContent !== indicator) pane.focusLabel.textContent = indicator;
    pane.element.dataset.tabId = tab.id;
    pane.back.disabled = !tab.back.length;
    pane.forward.disabled = !tab.forward.length;
    pane.up.disabled = !api.canGoUp(tab);
  }

  function sync(
    tabs,
    activeId,
    render,
    { preserve = false, refreshTabId } = {},
  ) {
    const wasSplit = split;
    split = tabs.length === 2;
    host.classList.toggle("is-split", split);
    separator.hidden = !split;
    if (split && !wasSplit) scrollArea.scrollTop = 0;
    const source =
      draggedElement &&
      panes.find(({ element }) => element.contains(draggedElement));
    const assigned = new Set();
    const restoreScroll = [];
    const available = (pane) =>
      pane !== source &&
      !assigned.has(pane) &&
      !tabs.some((tab) => tab.id === pane.tab?.id);
    tabs.forEach((tab, index) => {
      const pane =
        (!split && !source
          ? panes[0]
          : panes.find((p) => p.tab?.id === tab.id)) ||
        panes.find(available) ||
        (() => {
          const element = blueprint.cloneNode(true);
          host.append(element);
          const added = register(element);
          panes.push(added);
          return added;
        })();
      assigned.add(pane);
      const sameTab = pane.tab === tab && !pane.element.inert;
      pane.tab = tab;
      pane.element.hidden = false;
      pane.element.inert = false;
      pane.element.classList.remove("is-parked");
      pane.element.style.order = 2 * index;
      pane.element.dataset.position = String(index);
      updateNavigation(pane, activeId);
      const refresh = tab.id === refreshTabId;
      if (
        pane !== source &&
        (refresh || !preserve || !sameTab || split !== wasSplit)
      ) {
        pane.dispose?.({ abortUnused: refresh });
        render(pane, tab);
        restoreScroll.push(() => restorePosition(pane));
      } else if (!sameTab || split !== wasSplit) {
        restoreScroll.push(() => restorePosition(pane));
      }
      pane.observer?.observe(pane.more);
    });
    for (const pane of [...panes]) {
      if (assigned.has(pane)) continue;
      if (pane === source) {
        pane.element.inert = true;
        pane.element.classList.add("is-parked");
        pane.observer?.disconnect();
        continue;
      }
      if (pane.tab || !pane.element.hidden) release(pane);
      if (pane.element !== original) {
        pane.element.remove();
        panes.splice(panes.indexOf(pane), 1);
      }
    }
    return () => restoreScroll.forEach((restore) => restore());
  }

  function setRatio(next) {
    ratio = Math.max(25, Math.min(75, next));
    host.style.setProperty("--library-split-ratio", ratio + "%");
    separator.setAttribute("aria-valuenow", String(Math.round(ratio)));
  }
  function vertical() {
    return getComputedStyle(host).flexDirection === "column";
  }

  separator.innerHTML = `<span aria-hidden="true">${icon("MoreHorizontal")}</span>`;
  separator.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    separator.setPointerCapture(event.pointerId);
  });
  separator.addEventListener("pointermove", (event) => {
    if (!separator.hasPointerCapture(event.pointerId)) return;
    const bounds = host.getBoundingClientRect();
    setRatio(
      vertical()
        ? ((event.clientY - bounds.top) / bounds.height) * 100
        : ((event.clientX - bounds.left) / bounds.width) * 100,
    );
  });
  separator.addEventListener("keydown", (event) => {
    const keys = vertical()
      ? ["ArrowUp", "ArrowDown"]
      : ["ArrowLeft", "ArrowRight"];
    if (keys.includes(event.key) || ["Home", "End"].includes(event.key)) {
      event.preventDefault();
      setRatio(
        event.key === "Home"
          ? 25
          : event.key === "End"
            ? 75
            : ratio + (event.key === keys[0] ? -5 : 5),
      );
    }
  });
  const orientation = window.matchMedia("(max-width: 700px)");
  function setOrientation() {
    separator.setAttribute(
      "aria-orientation",
      orientation.matches ? "horizontal" : "vertical",
    );
  }
  orientation.addEventListener("change", setOrientation);
  setOrientation();

  return {
    get,
    sync,
    capture,
    startDrag(element) {
      draggedElement = element;
    },
    endDrag() {
      if (!draggedElement) return false;
      draggedElement = null;
      for (const pane of panes) pane.element.classList.remove("drop-target");
      return true;
    },
  };
}
