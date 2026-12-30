import { hydrateIcons } from "./icons.js";

export function handleMenuKeys(event, menu, close) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close(true);
  } else if (event.key === "Tab") {
    close(true);
  } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    const items = [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    event.preventDefault();
    event.stopPropagation();
    const index = items.indexOf(document.activeElement);
    const step = event.key === "ArrowUp" ? -1 : 1;
    const next = event.key === "Home" || index < 0 && step > 0 ? items[0]
      : event.key === "End" || index < 0 ? items.at(-1)
      : items[(index + step + items.length) % items.length];
    next.focus();
  }
}

function installTooltips(mobile) {
  const tip = document.createElement("div");
  tip.id = "vaultTooltip";
  tip.className = "vault-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);
  let trigger, enter, leave;
  const targetOf = event => event.target.closest?.("[data-vault-tooltip]");
  function dismiss() {
    clearTimeout(enter);
    clearTimeout(leave);
    if (trigger?.getAttribute("aria-describedby") === tip.id)
      trigger.removeAttribute("aria-describedby");
    if (!tip.hidden) tip.hidden = true;
    trigger = null;
  }
  function schedule(target, delay) {
    if (!target || mobile.matches || target.disabled || trigger === target) return;
    dismiss();
    trigger = target;
    enter = setTimeout(() => {
      if (!target.isConnected || !target.getClientRects().length || target.closest("[inert]")) {
        dismiss();
        return;
      }
      const content = target.dataset.vaultTooltip;
      if (!content) return;
      tip.textContent = content;
      tip.hidden = false;
      const { left, width, top, bottom } = target.getBoundingClientRect();
      tip.style.left = Math.max(8, Math.min(left + (width - tip.offsetWidth) / 2,
        window.innerWidth - tip.offsetWidth - 8)) + "px";
      tip.style.top = (bottom + tip.offsetHeight + 12 <= window.innerHeight
        ? bottom + 6 : Math.max(8, top - tip.offsetHeight - 6)) + "px";
      if (content !== target.getAttribute("aria-label") && !target.hasAttribute("aria-describedby"))
        target.setAttribute("aria-describedby", tip.id);
    }, delay);
  }
  document.addEventListener("pointerover", event => {
    if (event.pointerType !== "mouse") return;
    if (tip.contains(event.target)) clearTimeout(leave);
    else schedule(targetOf(event), 320);
  });
  document.addEventListener("pointerout", event => {
    if (!trigger || !trigger.contains(event.target) && !tip.contains(event.target)) return;
    const next = event.relatedTarget;
    if (next?.nodeType && (trigger.contains(next) || tip.contains(next))) return;
    clearTimeout(leave);
    leave = setTimeout(dismiss, 100);
  });
  document.addEventListener("focusin", event => {
    if (event.target.matches?.(":focus-visible")) schedule(targetOf(event), 140);
  });
  document.addEventListener("focusout", event => {
    if (targetOf(event) === trigger) dismiss();
  });
  document.addEventListener("pointerdown", dismiss, true);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") dismiss();
  }, true);
  window.addEventListener("resize", dismiss);
  window.addEventListener("scroll", dismiss, true);
}

export function installInterface() {
  const $ = (id) => document.getElementById(id);
  const visible = (el) =>
    !el.hidden &&
    getComputedStyle(el).display !== "none" &&
    getComputedStyle(el).visibility !== "hidden";
  const controls = (el) =>
    [
      ...el.querySelectorAll(
        'button,a[href],input,select,textarea,[tabindex="0"]',
      ),
    ].filter(
      (x) =>
        !x.disabled &&
        !x.closest("[inert]") &&
        visible(x) &&
        x.getClientRects().length,
    );
  let stack = [],
    drawerWasOpen = false;
  const restore = new Map(),
    sidebar = $("sidebar"),
    mobile = matchMedia("(max-width:760px)");
  const backdrop = document.createElement("button");
  backdrop.type = "button";
  backdrop.className = "sidebar-backdrop";
  backdrop.setAttribute("aria-label", "Fechar navegação");
  backdrop.hidden = true;
  document.querySelector(".app-frame").append(backdrop);
  installTooltips(mobile);
  backdrop.onclick = () => sidebar.classList.remove("mobile-open");
  function refresh() {
    hydrateIcons();
    const dialogs = [
      ...document.querySelectorAll(".modal-overlay,.lightbox,.manga-reader"),
    ];
    dialogs.forEach((el, i) => {
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-modal", "true");
      el.tabIndex = -1;
      const title = el.querySelector("h2,.manga-title");
      if (title) {
        title.id ||= `dialog-title-${i}`;
        el.setAttribute("aria-labelledby", title.id);
      } else
        el.setAttribute(
          "aria-label",
          el.id === "lightbox"
            ? "Visualizador de arquivo"
            : "Leitor de imagens",
        );
    });
    const opened = dialogs.filter(
      (el) => el.classList.contains("active") || el.style.display === "flex",
    );
    const additions = opened.filter((el) => !stack.includes(el)),
      closed = stack.filter((el) => !opened.includes(el));
    stack = [...stack.filter((el) => opened.includes(el)), ...additions];
    additions.forEach((el) => restore.set(el, document.activeElement));
    const top = stack.at(-1);
    dialogs.forEach((el) => (el.inert = !opened.includes(el) || el !== top));
    stack.forEach((el, i) => {
      const z = String(10000 + i * 10);
      if (el.style.zIndex !== z) el.style.zIndex = z;
    });
    document.querySelector(".app-frame").inert = !!top;
    $("uploadPanel").inert = !!top;
    if (additions.length) {
      const el = additions.at(-1),
        initial = el.querySelector(".cancel,[data-initial-focus]");
      (initial && visible(initial) ? initial : controls(el)[0] || el).focus();
    } else if (closed.length) {
      const target = restore.get(closed[0]);
      if (target?.isConnected && !target.closest("[inert]")) target.focus();
      else if (top) (controls(top)[0] || top).focus();
      closed.forEach((el) => restore.delete(el));
    }
    const drawer = mobile.matches && sidebar.classList.contains("mobile-open");
    sidebar.inert = mobile.matches
      ? !drawer
      : sidebar.classList.contains("hidden");
    $("main").inert = drawer;
    const hideBackdrop = !drawer || !!top;
    if (backdrop.hidden !== hideBackdrop) backdrop.hidden = hideBackdrop;
    $("sidebarOpenBtn").setAttribute("aria-expanded", String(drawer));
    $("sidebarOpenBtn").setAttribute("aria-controls", "sidebar");
    if (drawer && !drawerWasOpen && !top) $("sidebarToggle").focus();
    if (!drawer && drawerWasOpen && !top) $("sidebarOpenBtn").focus();
    drawerWasOpen = drawer;
    document
      .querySelectorAll(".folder-item,.move-folder-item,.fbc-seg[data-idx]")
      .forEach((el) => {
        if (!el.querySelector("button") && el.tagName !== "BUTTON") {
          el.tabIndex = 0;
          el.setAttribute("role", "button");
        }
      });
    document.querySelectorAll(".folder-expander").forEach((el) => {
      el.disabled = el.classList.contains("empty");
      el.setAttribute("aria-label", "Expandir ou recolher subpastas");
    });
  }
  new MutationObserver(refresh).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden"],
  });
  mobile.addEventListener("change", refresh);
  document.addEventListener("click", (e) => {
    if (e.target.closest(".app-nav-item,.sidebar .chip"))
      sidebar.classList.remove("mobile-open");
  });
  document.addEventListener(
    "keydown",
    (e) => {
      const top = stack.at(-1) || (drawerWasOpen ? sidebar : null);
      if (top && e.key === "Tab") {
        const list = controls(top);
        if (!list.length) {
          e.preventDefault();
          top.focus();
          return;
        }
        if (
          e.shiftKey &&
          (document.activeElement === list[0] ||
            !top.contains(document.activeElement))
        ) {
          e.preventDefault();
          list.at(-1).focus();
        } else if (
          !e.shiftKey &&
          (document.activeElement === list.at(-1) ||
            !top.contains(document.activeElement))
        ) {
          e.preventDefault();
          list[0].focus();
        }
      }
      if (
        top?.id === "mangaReader" &&
        top === document.fullscreenElement &&
        e.key === "Escape"
      ) {
        if (e.target.closest("#mtConfirm[open]")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        top.querySelector("#mangaFullscreen").click();
        return;
      }
      if (top && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (top === sidebar) sidebar.classList.remove("mobile-open");
        else {
          const close = [
            ...top.querySelectorAll(
              '.cancel,[id^="close"],#lightboxClose,#mangaClose,#skipConfig',
            ),
          ].find(visible);
          if (close) close.click();
          else top.classList.remove("active");
        }
      }
      if (
        ["Enter", " "].includes(e.key) &&
        e.target.matches('[role="button"][tabindex="0"]')
      ) {
        e.preventDefault();
        e.target.click();
      }
      if (e.key === "Escape" && !top) {
        document
          .querySelectorAll(".topbar-panel:not([hidden]) .panel-close")
          .forEach((el) => el.click());
      }
    },
    true,
  );
  $("syncNowBtn").addEventListener("click", () =>
    navigator.storage?.persist?.().catch(() => {}),
  );
  refresh();
}
