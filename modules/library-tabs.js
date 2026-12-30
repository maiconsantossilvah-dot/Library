export const ROOT_ID = "root";
export const PAGE_SIZE = 60;
export const TAB_SESSION_KEY = "vault_library_tabs_v1";
const HISTORY_LIMIT = 50;
const CLOSED_LIMIT = 20;
const VIEW_MODES = ["grid", "list", "gallery", "folders", "timeline"];
const SORT_MODES = ["newest", "oldest", "name", "size", "type", "rating"];
const CONTENT_SCOPES = [
  "all",
  "media",
  "image",
  "video",
  "document",
  "duplicates",
  "screenshots",
  "trash",
  "recent",
  "untagged",
  "largeVideos",
  "important",
  "favorites",
];

function location(value = {}) {
  return {
    folderId:
      typeof value.folderId === "string" && value.folderId.trim()
        ? value.folderId
        : ROOT_ID,
    scrollTop: Number.isFinite(value.scrollTop)
      ? Math.max(0, value.scrollTop)
      : 0,
    artistView: ["justified", "masonry", "grid", "files"].includes(value.artistView)
      ? value.artistView : "",
    shelfPage: Number.isSafeInteger(value.shelfPage)
      ? Math.max(1, value.shelfPage)
      : 1,
    visibleLimit: Number.isSafeInteger(value.visibleLimit)
      ? Math.max(PAGE_SIZE, value.visibleLimit)
      : PAGE_SIZE,
  };
}

function history(value) {
  return Array.isArray(value)
    ? value
        .slice(-HISTORY_LIMIT)
        .filter((entry) => entry && typeof entry === "object")
        .map(location)
    : [];
}

function createTab(value = {}, id = crypto.randomUUID()) {
  return {
    id,
    ...location(value),
    back: history(value.back),
    forward: history(value.forward),
    viewMode: VIEW_MODES.includes(value.viewMode) ? value.viewMode : "grid",
    contentScope: CONTENT_SCOPES.includes(value.contentScope)
      ? value.contentScope
      : "all",
    sort: SORT_MODES.includes(value.sort) ? value.sort : "newest",
    compact: value.compact === true,
    selectedIds: new Set(),
    selectMode: false,
    includeLinkedAccounts: value.includeLinkedAccounts === true,
    linkedAccountFilter: value.linkedAccountFilter || "all",
  };
}

function visit(tab, destination) {
  tab.selectedIds.clear();
  Object.assign(tab, destination, {
    selectMode: false,
    contentScope: "all",
    includeLinkedAccounts: false,
    linkedAccountFilter: "all",
  });
}

function pushLocation(stack, tab) {
  stack.push(location(tab));
  if (stack.length > HISTORY_LIMIT) stack.shift();
}

export function createLibraryTabs(saved, legacy) {
  const ids = new Set();
  const tabs = [];
  for (const item of Array.isArray(saved?.tabs) ? saved.tabs : []) {
    if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id))
      continue;
    tabs.push(createTab(item, item.id));
    ids.add(item.id);
  }
  if (!tabs.length) tabs.push(createTab(legacy));
  let activeId = ids.has(saved?.activeId) ? saved.activeId : tabs[0].id;
  const closed = [];
  let splitIds =
    Array.isArray(saved?.splitIds) &&
    saved.splitIds.length === 2 &&
    new Set(saved.splitIds).size === 2 &&
    saved.splitIds.includes(activeId) &&
    saved.splitIds.every((id) => ids.has(id))
      ? saved.splitIds.slice()
      : null;
  const find = (id) => tabs.find((tab) => tab.id === id);
  const activate = (id) => {
    if (id === activeId || !find(id)) return false;
    if (splitIds && !splitIds.includes(id))
      splitIds[splitIds.indexOf(activeId)] = id;
    activeId = id;
    return true;
  };
  const insert = (tab, index = tabs.length) => {
    tabs.splice(index, 0, tab);
    activate(tab.id);
    return tab;
  };

  return {
    get tabs() {
      return tabs;
    },
    get active() {
      return find(activeId);
    },
    get visible() {
      return splitIds ? splitIds.map(find) : [find(activeId)];
    },
    get split() {
      return !!splitIds;
    },
    get canReopen() {
      return closed.length > 0;
    },
    find,
    activate,
    open: (folderId = ROOT_ID) => insert(createTab({ folderId })),
    duplicate(id = activeId) {
      const source = find(id);
      return source && insert(createTab(source), tabs.indexOf(source) + 1);
    },
    close(id, mode = "single") {
      const index = tabs.findIndex((tab) => tab.id === id);
      if (index < 0) return false;
      const shouldClose = (_, i) =>
        mode === "others"
          ? i !== index
          : mode === "right"
            ? i > index
            : i === index;
      const removed = tabs.flatMap((tab, i) =>
        shouldClose(tab, i) ? [{ tab, index: i }] : [],
      );
      if (!removed.length) return false;
      for (const entry of removed) {
        entry.tab.selectedIds.clear();
        entry.tab.selectMode = false;
        closed.push(entry);
      }
      if (closed.length > CLOSED_LIMIT)
        closed.splice(0, closed.length - CLOSED_LIMIT);
      tabs.splice(
        0,
        tabs.length,
        ...tabs.filter((tab, i) => !shouldClose(tab, i)),
      );
      if (!tabs.length) tabs.push(createTab());
      const previousActive = activeId;
      if (!find(activeId))
        activeId = (find(id) || tabs[Math.min(index, tabs.length - 1)]).id;
      if (splitIds) {
        const survivor = splitIds.find(
          (tabId) => find(tabId) && tabId !== activeId,
        );
        if (survivor)
          splitIds = splitIds.map((tabId) =>
            tabId === survivor ? survivor : activeId,
          );
        else if (!splitIds.every(find) || !splitIds.includes(previousActive))
          splitIds = null;
      }
      return true;
    },
    reopen() {
      const entry = closed.pop();
      return entry && insert(entry.tab, Math.min(entry.index, tabs.length));
    },
    reorder(id, targetId, after = false) {
      const tab = find(id);
      const target = find(targetId);
      if (!tab || !target || tab === target) return false;
      tabs.splice(tabs.indexOf(tab), 1);
      tabs.splice(tabs.indexOf(target) + Number(after), 0, tab);
      return true;
    },
    cycle(offset) {
      const index = tabs.findIndex((tab) => tab.id === activeId);
      return activate(tabs[(index + offset + tabs.length) % tabs.length].id);
    },
    toggleSplit() {
      if (splitIds) {
        splitIds = null;
        return;
      }
      const index = tabs.findIndex((tab) => tab.id === activeId);
      const other =
        tabs[index + 1] || tabs[index - 1] || createTab(find(activeId));
      if (!find(other.id)) tabs.push(other);
      splitIds = [activeId, other.id];
    },
    navigate(folderId) {
      const tab = find(activeId);
      const next = location({ folderId });
      if (next.folderId === tab.folderId) {
        tab.contentScope = "all";
        return false;
      }
      const matchesFolder = (entry) => entry.folderId === next.folderId;
      const remembered =
        tab.back.findLast(matchesFolder) ?? tab.forward.findLast(matchesFolder);
      pushLocation(tab.back, tab);
      tab.forward.length = 0;
      visit(tab, remembered ?? next);
      return true;
    },
    travel(direction) {
      const tab = find(activeId);
      const stack = direction === "back" ? tab.back : tab.forward;
      if (!stack.length) return false;
      pushLocation(direction === "back" ? tab.forward : tab.back, tab);
      visit(tab, stack.pop());
      return true;
    },
    reconcile(isAvailable, fallback) {
      let changed = 0;
      for (const tab of [...tabs, ...closed.map((entry) => entry.tab)]) {
        tab.back = tab.back.filter((entry) => isAvailable(entry.folderId));
        tab.forward = tab.forward.filter((entry) =>
          isAvailable(entry.folderId),
        );
        if (isAvailable(tab.folderId)) continue;
        if (find(tab.id)) changed++;
        visit(tab, location({ folderId: fallback(tab.folderId) }));
      }
      return changed;
    },
    snapshot(inLibrary) {
      return {
        activeId,
        inLibrary,
        splitIds,
        tabs: tabs.map(({ selectedIds, selectMode, ...tab }) => tab),
      };
    },
  };
}

export function libraryTabShortcut(event) {
  const { altKey, ctrlKey, shiftKey, metaKey } = event;
  const key = event.key.toLowerCase();
  if (altKey && !ctrlKey && !shiftKey && !metaKey)
    return { arrowleft: "back", arrowright: "forward" }[key];
  if (!ctrlKey || altKey || metaKey) return;
  if (key === "tab") return shiftKey ? "previous" : "next";
  if (key === "t") return shiftKey ? "reopen" : "new";
  if (!shiftKey && (key === "w" || /^[1-9]$/.test(key)))
    return key === "w" ? "close" : key;
}
