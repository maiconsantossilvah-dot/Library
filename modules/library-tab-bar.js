import { icon } from "./icons.js";

const TAB_TYPE = "application/x-vault-library-tab";
const HOVER_DELAY = 450;

export function installLibraryTabBar(host, api) {
  const tablist = host.querySelector('[role="tablist"]');
  const list = host.querySelector("[data-library-tablist]");
  const menu = host.querySelector('[role="menu"]');
  const split = host.querySelector("[data-library-split]");
  const nodes = new Map();
  let draggedId = null;
  let hoverTarget = null;
  let hoverTimer;
  let menuAnchor;
  let renderedActiveId;
  let nextTabId = 0;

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
    if (restoreFocus) menuAnchor?.focus({ preventScroll: true });
    menuAnchor = null;
  }

  function showMenu(item, x, y) {
    closeMenu();
    const id = item.dataset.tabId;
    const index = api.tabs.tabs.findIndex((tab) => tab.id === id);
    const anchor = item.querySelector('[role="tab"]');
    menuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    const entries = [
      ["Nova aba", "new"],
      ["Duplicar aba", "duplicate"],
      ["Fechar aba", "close"],
      ["Fechar outras abas", "others", api.tabs.tabs.length < 2],
      ["Fechar abas à direita", "right", index === api.tabs.tabs.length - 1],
      ["Reabrir aba fechada", "reopen", !api.tabs.canReopen],
    ];
    menu.replaceChildren(
      ...entries.map(([label, command, disabled]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.tabIndex = -1;
        button.disabled = !!disabled;
        button.textContent = label;
        button.onclick = () => {
          closeMenu();
          api.command(command, id, { focus: true });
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
    menu.firstElementChild.focus();
  }

  function keepInView(item) {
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
  }

  function tabItem(event) {
    return event.target.closest?.("[data-tab-id]");
  }

  host.querySelector("[data-library-add]").onclick = () =>
    api.command("new", null, { focus: true });
  split.onclick = () => api.command("split");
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
  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll("button:not(:disabled)")];
    const index = items.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === "Tab") {
      closeMenu(true);
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const step = event.key === "ArrowUp" ? -1 : 1;
      const next =
        event.key === "Home"
          ? items[0]
          : event.key === "End"
            ? items.at(-1)
            : items[(index + step + items.length) % items.length];
      next.focus();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.contains(event.target)) closeMenu();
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
