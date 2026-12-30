import { icon } from "./icons.js";
import { handleMenuKeys } from "./interface.js";

const TAB_TYPE = "application/x-vault-library-tab";
const HOVER_DELAY = 450;

export function installLibraryTabBar(host, api) {
  const tablist = host.querySelector('[role="tablist"]');
  const list = host.querySelector("[data-library-tablist]");
  const menu = host.querySelector('[role="menu"]');
  const split = host.querySelector("[data-library-split]");
  const overflow = host.querySelector("[data-library-overflow]");
  const overflowCount = overflow.querySelector("[data-library-overflow-count]");
  const nodes = new Map();
  let draggedId = null;
  let hoverTarget = null;
  let hoverTimer;
  let menuAnchor;
  let renderedActiveId;
  let nextTabId = 0;
  let overflowFrame;

  function clearDrop() {
    clearTimeout(hoverTimer);
    hoverTarget = null;
    for (const item of list.querySelectorAll("[data-drop]"))
      delete item.dataset.drop;
  }

  function closeMenu(restoreFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
    menuAnchor?.removeAttribute("aria-expanded");
    if (restoreFocus) {
      if (menuAnchor?.hidden) focusActive();
      else menuAnchor?.focus({ preventScroll: true });
    }
    menuAnchor = null;
  }

  function openMenu(anchor, x, y, label, entries) {
    closeMenu();
    menuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    menu.setAttribute("aria-label", label);
    menu.replaceChildren(
      ...entries.map(([text, action, disabled, title]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.tabIndex = -1;
        button.disabled = !!disabled;
        button.textContent = text;
        if (title) button.title = title;
        button.onclick = () => {
          closeMenu();
          action?.();
        };
        return button;
      }),
    );
    menu.hidden = false;
    const left = Math.max(
      8,
      Math.min(x, window.innerWidth - menu.offsetWidth - 8),
    );
    const top = Math.max(
      8,
      Math.min(y, window.innerHeight - menu.offsetHeight - 8),
    );
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    menu.querySelector("button:not(:disabled)")?.focus();
  }

  function showMenu(item, x, y) {
    const id = item.dataset.tabId;
    const { tabs } = api.tabs;
    const index = tabs.findIndex((tab) => tab.id === id);
    const command = (name) => () => api.command(name, id, { focus: true });
    const reorder = (offset) => () => api.reorder(id, tabs[index + offset].id, offset > 0, true);
    openMenu(item.querySelector('[role="tab"]'), x, y, "Opções da aba", [
      ["Nova aba", command("new")],
      ["Duplicar aba", command("duplicate")],
      ["Mover à esquerda", reorder(-1), index === 0],
      ["Mover à direita", reorder(1), index === tabs.length - 1],
      ["Fechar aba", command("close")],
      ["Fechar outras abas", command("others"), tabs.length < 2],
      ["Fechar abas à direita", command("right"), index === tabs.length - 1],
      ["Reabrir aba fechada", command("reopen"), !api.tabs.canReopen],
    ]);
  }

  function tabsOutsideList() {
    const { left, right } = list.getBoundingClientRect();
    return api.tabs.tabs.filter(({ id }) => {
      const bounds = nodes.get(id)?.getBoundingClientRect();
      return bounds && (bounds.left < left - 1 || bounds.right > right + 1);
    });
  }

  function scheduleOverflow() {
    if (overflowFrame || !window.requestAnimationFrame) return;
    overflowFrame = window.requestAnimationFrame(() => {
      overflowFrame = null;
      if (host.hidden || !list.clientWidth) return;
      const reserve = overflow.hidden ? 0
        : overflow.offsetWidth + (Number.parseFloat(getComputedStyle(host).columnGap) || 0);
      const needed = list.scrollWidth > list.clientWidth + reserve + 1;
      if (needed === overflow.hidden) {
        overflow.hidden = !needed;
        if (needed) keepInView(nodes.get(api.tabs.active.id));
        else if (menuAnchor === overflow) closeMenu(true);
      }
      if (!needed) return;
      const count = tabsOutsideList().length;
      const label = "+" + count;
      if (overflowCount.textContent !== label) overflowCount.textContent = label;
      overflow.title = count === 1 ? "Uma aba fora da faixa" : count + " abas fora da faixa";
    });
  }

  function keepInView(item) {
    if (!item) return;
    const tabBounds = item.getBoundingClientRect();
    const listBounds = list.getBoundingClientRect();
    if (tabBounds.left < listBounds.left)
      list.scrollLeft -= listBounds.left - tabBounds.left;
    else if (tabBounds.right > listBounds.right)
      list.scrollLeft += tabBounds.right - listBounds.right;
  }

  function focusActive() {
    const item = nodes.get(api.tabs.active.id);
    item?.querySelector('[role="tab"]').focus({ preventScroll: true });
    if (item) keepInView(item);
  }

  function createItem(tab) {
    const item = document.createElement("div");
    item.className = "library-tab";
    item.dataset.tabId = tab.id;
    item.setAttribute("role", "presentation");
    item.draggable = true;
    item.innerHTML = `<button class="library-tab-label" id="library-tab-${++nextTabId}" type="button" role="tab" aria-controls="libraryPanes" aria-haspopup="menu">
      <span class="library-tab-icon" aria-hidden="true"></span><span></span></button>
      <button class="library-tab-close" type="button">${icon("X")}</button>`;
    return item;
  }

  function render() {
    const { active, tabs } = api.tabs;
    const present = new Set(tabs.map(({ id }) => id));
    for (const [id, item] of nodes) {
      if (present.has(id)) continue;
      item.remove();
      nodes.delete(id);
    }
    let cursor = list.firstElementChild;
    for (const tab of tabs) {
      let item = nodes.get(tab.id);
      if (!item) {
        item = createItem(tab);
        nodes.set(tab.id, item);
      }
      const { title, path, iconName } = api.location(tab.folderId);
      const button = item.firstElementChild;
      const close = item.lastElementChild;
      const selected = tab === active;
      const mark = button.firstElementChild;
      if (mark.dataset.symbol !== iconName) {
        mark.dataset.symbol = iconName;
        mark.innerHTML = icon(iconName);
      }
      if (button.lastElementChild.textContent !== title) {
        button.lastElementChild.textContent = title;
        close.setAttribute("aria-label", "Fechar aba " + title);
      }
      if (item.title !== path) item.title = path;
      if (button.tabIndex !== (selected ? 0 : -1))
        button.tabIndex = selected ? 0 : -1;
      if (close.tabIndex !== button.tabIndex) close.tabIndex = button.tabIndex;
      if (button.getAttribute("aria-selected") !== String(selected))
        button.setAttribute("aria-selected", String(selected));
      item.classList.toggle("is-active", selected);
      if (item !== cursor) list.insertBefore(item, cursor);
      cursor = item.nextElementSibling;
    }
    // Close buttons stay outside the tablist in the accessibility tree.
    const owned = tabs
      .map(({ id }) => nodes.get(id).firstElementChild.id)
      .join(" ");
    if (tablist.getAttribute("aria-owns") !== owned)
      tablist.setAttribute("aria-owns", owned);
    split.classList.toggle("active", api.tabs.split);
    split.setAttribute("aria-pressed", String(api.tabs.split));
    if (active.id !== renderedActiveId) {
      keepInView(nodes.get(active.id));
      renderedActiveId = active.id;
    }
    scheduleOverflow();
  }

  function tabItem(event) {
    return event.target.closest?.("[data-tab-id]");
  }

  host.querySelector("[data-library-add]").onclick = () =>
    api.command("new", null, { focus: true });
  split.onclick = () => api.command("split");
  overflow.onclick = () => {
    if (menuAnchor === overflow) {
      closeMenu(true);
      return;
    }
    const bounds = overflow.getBoundingClientRect();
    const entries = tabsOutsideList().map(tab => {
      const { title, path } = api.location(tab.folderId);
      return [title, () => api.command("activate", tab.id, { focus: true }), false, path];
    });
    if (entries.length) openMenu(overflow, bounds.left, bounds.bottom, "Abas fora da faixa", entries);
  };
  list.addEventListener("scroll", scheduleOverflow, { passive: true });
  if ("ResizeObserver" in window) new ResizeObserver(scheduleOverflow).observe(list);
  list.addEventListener("click", (event) => {
    const item = tabItem(event);
    if (!item) return;
    closeMenu();
    api.command(
      event.target.closest(".library-tab-close") ? "close" : "activate",
      item.dataset.tabId,
      { focus: true },
    );
  });
  list.addEventListener("contextmenu", (event) => {
    const item = tabItem(event);
    if (!item) return;
    event.preventDefault();
    const bounds = item.getBoundingClientRect();
    showMenu(
      item,
      event.clientX || bounds.left,
      event.clientY || bounds.bottom,
    );
  });
  list.addEventListener("keydown", (event) => {
    const item = tabItem(event);
    if (!item) return;
    const id = item.dataset.tabId;
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      event.preventDefault();
      const bounds = item.getBoundingClientRect();
      showMenu(item, bounds.left, bounds.bottom);
      return;
    }
    if (
      !["ArrowLeft", "ArrowRight", "Home", "End", "Delete"].includes(
        event.key,
      ) ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey !== event.shiftKey
    )
      return;
    const tabs = api.tabs.tabs;
    const index = tabs.findIndex((tab) => tab.id === id);
    const offset = event.key === "ArrowLeft" ? -1 : 1;
    event.preventDefault();
    if (event.ctrlKey) {
      if (event.key.startsWith("Arrow") && tabs[index + offset])
        api.reorder(id, tabs[index + offset].id, offset > 0, true);
    } else if (event.key === "Delete") {
      api.command("close", id, { focus: true });
    } else {
      const target =
        event.key === "Home"
          ? tabs[0]
          : event.key === "End"
            ? tabs.at(-1)
            : tabs[(index + offset + tabs.length) % tabs.length];
      api.command("activate", target.id, { focus: true });
    }
  });
  menu.addEventListener("keydown", event => handleMenuKeys(event, menu, closeMenu));
  document.addEventListener("pointerdown", (event) => {
    if (!menu.contains(event.target) && !overflow.contains(event.target)) closeMenu();
  });
  host.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !host.contains(event.relatedTarget)) closeMenu();
  });

  list.addEventListener("dragstart", (event) => {
    const item = tabItem(event);
    if (!item || !event.dataTransfer) return;
    draggedId = item.dataset.tabId;
    event.dataTransfer.setData(TAB_TYPE, draggedId);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    const item = tabItem(event);
    const internal = api.isItemDrag(event);
    if (!item || (!draggedId && !internal)) {
      clearDrop();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (draggedId) {
      clearDrop();
      if (item.dataset.tabId !== draggedId) {
        const bounds = item.getBoundingClientRect();
        item.dataset.drop =
          event.clientX > bounds.left + bounds.width / 2 ? "after" : "before";
      }
    } else if (hoverTarget !== item) {
      clearDrop();
      hoverTarget = item;
      item.dataset.drop = "directory";
      hoverTimer = setTimeout(
        () => api.command("activate", item.dataset.tabId),
        HOVER_DELAY,
      );
    }
  });
  list.addEventListener("dragleave", (event) => {
    if (tabItem(event) !== event.relatedTarget?.closest?.("[data-tab-id]"))
      clearDrop();
  });
  list.addEventListener("drop", (event) => {
    const item = tabItem(event);
    if (!item || (!draggedId && !api.isItemDrag(event))) return;
    event.preventDefault();
    event.stopPropagation();
    if (draggedId)
      api.reorder(
        draggedId,
        item.dataset.tabId,
        item.dataset.drop === "after",
        true,
      );
    else api.drop(event, item.dataset.tabId);
    draggedId = null;
    clearDrop();
  });
  document.addEventListener(
    "dragend",
    () => {
      draggedId = null;
      clearDrop();
    },
    true,
  );

  return { render, focusActive, closeMenu, clearDrop };
}
