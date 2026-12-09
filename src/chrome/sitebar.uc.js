(function siteBar() {
  if (window.__siteBarInstalled) return;
  window.__siteBarInstalled = true;

  try {
    Components.classes["@mozilla.org/moz/jssubscript-loader;1"]
      .getService(Components.interfaces.mozIJSSubScriptLoader)
      .loadSubScript("resource://sitebar/locales/sitebar-locales.js", window, "UTF-8");
  } catch (error) {
    console.error("SiteBar: localization resource could not be loaded", error);
  }
  const t = (key, args) => window.SiteBarL10n?.get(key, args) || key;

  // Keep the V2 profile on horizontal tabs and disable Firefox's vertical-tabs toggle.
  try {
    Services.prefs.setBoolPref("sidebar.verticalTabs", false);
    Services.prefs.lockPref("sidebar.verticalTabs");
    const positionDefaultedPref = "sitebar.v2.panelPositionDefaulted";
    if (!Services.prefs.getBoolPref(positionDefaultedPref, false)) {
      Services.prefs.clearUserPref("sidebar.position_start");
      Services.prefs.setBoolPref(positionDefaultedPref, true);
    }
  } catch (_error) {}

  // The customization screen is loaded in the #sidebar browser, then renders
  // the toggle inside its own shadow root. Inspect that separate document too.
  const observedRoots = new WeakSet();
  function observeVerticalTabsRoot(root) {
    if (observedRoots.has(root)) return;
    const target = root.nodeType === Node.DOCUMENT_NODE ? root.documentElement : root;
    if (!target) return;
    observedRoots.add(root);
    new MutationObserver(refreshSidebarCustomization).observe(target, {
      childList: true,
      subtree: true,
    });
  }

  function hideVerticalTabsSetting() {
    const pending = [document];
    const sidebarDocument = document.getElementById("sidebar")?.contentDocument;
    if (sidebarDocument?.documentElement) pending.push(sidebarDocument);

    while (pending.length) {
      const root = pending.pop();
      observeVerticalTabsRoot(root);
      for (const control of root.querySelectorAll(
        'moz-checkbox#vertical-tabs, moz-checkbox[name="verticalTabs"], [data-l10n-id="sidebar-vertical-tabs"]'
      )) {
        control.hidden = true;
        control.setAttribute("aria-hidden", "true");
        control.style.setProperty("display", "none", "important");
      }

      for (const element of root.querySelectorAll("*")) {
        const shadowRoot = element.shadowRoot;
        if (!shadowRoot) continue;
        pending.push(shadowRoot);
      }
    }
  }

  const sidebarBrowser = document.getElementById("sidebar");
  sidebarBrowser?.addEventListener("load", refreshSidebarCustomization, true);
  sidebarBrowser?.addEventListener("pageshow", refreshSidebarCustomization, true);
  hideVerticalTabsSetting();

  const assignedItemsPref = "sitebar.v2.assignedItems";
  const defaultPanelWidthPref = "sitebar.v2.defaultPanelWidth";
  const siteNotificationsEnabledPref = "sitebar.v2.siteNotificationsEnabled";
  const assignedIconIds = [
    "home", "mail", "calendar", "clock", "chat", "contacts", "phone", "video-call",
    "notes", "document", "spreadsheet", "presentation", "book", "bookmark", "rss", "newspaper",
    "globe", "compass", "map", "location", "weather", "cloud", "folder", "download", "upload",
    "search", "calculator", "terminal", "code", "database", "bug", "puzzle", "camera", "image",
    "video", "play", "music", "headphones", "microphone", "podcast", "gamepad", "shopping-bag",
    "cart", "wallet", "chart", "briefcase", "graduation", "lightbulb", "settings", "shield",
  ];
  const assignedIconLibrary = assignedIconIds.map(id => [id, t(`icon-${id}`)]);
  const assignedIconLibraryIds = new Set(assignedIconLibrary.map(([id]) => id));
  function normalizeAssignedIcon(icon) {
    return icon === "page" || assignedIconLibraryIds.has(icon)
      ? icon
      : "page";
  }
  const defaultAssignedItems = [];
  function loadAssignedItems() {
    const raw = Services.prefs.getStringPref(assignedItemsPref, "");
    if (!raw) {
      Services.prefs.setStringPref(assignedItemsPref, JSON.stringify(defaultAssignedItems));
      return defaultAssignedItems.map(item => ({ ...item }));
    }
    try {
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved)) throw new Error("Invalid assigned cards data");
      const ids = new Set();
      return saved.filter(item => {
        if (!item || typeof item.id !== "string" || typeof item.name !== "string" || ids.has(item.id)) return false;
        ids.add(item.id);
        return true;
      }).map(item => ({
        id: item.id,
        name: item.name,
        title: typeof item.title === "string" ? item.title : item.name,
        titleMode: item.titleMode === "page" ? "page" : "manual",
        url: typeof item.url === "string" ? item.url : "",
        icon: Number(item.iconSelectionVersion) >= 1
          ? normalizeAssignedIcon(item.icon)
          : "page",
        iconSelectionVersion: 2,
        panelMode: item.panelMode === "overlay" ? "overlay" : "native",
        pinned: item.pinned === true,
        hasNotification: item.hasNotification === true,
        panelWidth: Number.isFinite(Number(item.panelWidth)) && Number(item.panelWidth) >= 180
          ? Math.round(Number(item.panelWidth))
          : null,
        zoom: Number.isFinite(Number(item.zoom)) && Number(item.zoom) >= 0.3 && Number(item.zoom) <= 3
          ? Number(item.zoom)
          : 1,
      }));
    } catch (_error) {
      Services.prefs.setStringPref(assignedItemsPref, JSON.stringify(defaultAssignedItems));
      return defaultAssignedItems.map(item => ({ ...item }));
    }
  }
  let assignedItems = loadAssignedItems();
  const addAssignedTool = {
    id: "viewSiteBarAddAssigned",
    name: "sitebarv2addassigned",
    title: t("add-card"),
    iconUrl: "resource://sitebar/icons/sitebar-plus.svg",
  };
  function assignedIconUrl(item) {
    if (item?.icon === "page") {
      const pageUrl = assignedPanelUrl(item);
      if (pageUrl && !pageUrl.startsWith("about:blank#")) return `page-icon:${pageUrl}`;
      return "resource://sitebar/icons/sitebar-icon-globe.svg";
    }
    if (assignedIconLibraryIds.has(item?.icon)) {
      return `resource://sitebar/icons/sitebar-icon-${item.icon}.svg`;
    }
    return "resource://sitebar/icons/sitebar-icon-globe.svg";
  }
  function saveAssignedItems() {
    Services.prefs.setStringPref(assignedItemsPref, JSON.stringify(assignedItems));
  }
  const iconOrderPref = "sitebar.v2.iconOrder";
  const dragRoots = new WeakSet();
  const assignedPanelBrowsers = new Map();
  let assignedLauncher = null;
  let siteNotificationObserverInstalled = false;
  function areSiteNotificationsEnabled() {
    return Services.prefs.getBoolPref(siteNotificationsEnabledPref, true);
  }
  function assignedItemOrigin(item) {
    const url = assignedPanelUrl(item);
    if (!url || url.startsWith("about:blank#")) return null;
    try { return new URL(url).origin; } catch (_error) { return null; }
  }
  function updateAssignedNotificationBadges() {
    const root = assignedLauncher?.shadowRoot;
    if (!root) return;
    for (const item of assignedItems) {
      const showBadge = areSiteNotificationsEnabled() && item.hasNotification === true;
      for (const button of root.querySelectorAll(`moz-button[view="${item.id}"]`)) {
        if (showBadge) button.setAttribute("sitebar-notification-badge", "true");
        else button.removeAttribute("sitebar-notification-badge");
      }
    }
  }
  function installAssignedNotificationBadgeStyle(launcher) {
    assignedLauncher = launcher;
    const root = launcher?.shadowRoot;
    if (!root) return;
    if (!root.getElementById("sitebar-notification-badge-style")) {
      const style = document.createElement("style");
      style.id = "sitebar-notification-badge-style";
      style.textContent = `
        moz-button[sitebar-notification-badge] {
          position: relative !important;
          overflow: visible !important;
        }
        moz-button[sitebar-notification-badge]::after {
          content: "" !important;
          position: absolute !important;
          inline-size: 8px !important;
          block-size: 8px !important;
          inset-inline-end: 4px !important;
          inset-block-end: 4px !important;
          border: 1.5px solid var(--sidebar-background-color, var(--toolbar-bgcolor, Canvas)) !important;
          border-radius: 50% !important;
          background: #e02424 !important;
          box-sizing: border-box !important;
          pointer-events: none !important;
          z-index: 2 !important;
        }
      `;
      root.appendChild(style);
    }
    if (!launcher.__siteBarNotificationBadgeObserver) {
      const observer = new MutationObserver(updateAssignedNotificationBadges);
      observer.observe(root, { childList: true, subtree: true });
      launcher.__siteBarNotificationBadgeObserver = observer;
    }
    updateAssignedNotificationBadges();
  }
  function clearAssignedNotification(itemId) {
    const item = assignedItems.find(entry => entry.id === itemId);
    if (!item || item.hasNotification !== true) return;
    item.hasNotification = false;
    saveAssignedItems();
    const controller = window.SidebarController;
    if (controller) syncAssignedItem(item, controller);
    window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
    window.requestAnimationFrame(updateAssignedNotificationBadges);
  }
  function setSiteNotificationsEnabled(enabled) {
    Services.prefs.setBoolPref(siteNotificationsEnabledPref, !!enabled);
    if (enabled) {
      if (!siteNotificationObserverInstalled) {
        Services.obs.addObserver(siteNotificationObserver, "web-notification-shown");
        siteNotificationObserverInstalled = true;
      }
      return;
    }

    if (siteNotificationObserverInstalled) {
      Services.obs.removeObserver(siteNotificationObserver, "web-notification-shown");
      siteNotificationObserverInstalled = false;
    }
    let changed = false;
    for (const item of assignedItems) {
      if (item.hasNotification) {
        item.hasNotification = false;
        changed = true;
        if (window.SidebarController) syncAssignedItem(item, window.SidebarController);
      }
    }
    if (changed) saveAssignedItems();
    window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
    window.requestAnimationFrame(updateAssignedNotificationBadges);
  }
  const siteNotificationObserver = {
    observe(subject, topic) {
      if (topic !== "web-notification-shown" || !areSiteNotificationsEnabled()) return;
      let alert;
      try {
        alert = subject?.QueryInterface(Components.interfaces.nsIAlertNotification);
      } catch (_error) {
        return;
      }
      const principal = alert?.principal;
      const origin = principal?.originNoSuffix || String(principal?.origin || "").split("^")[0];
      if (!origin || origin === "null") return;
      const item = assignedItems.find(entry => assignedItemOrigin(entry) === origin);
      if (!item || item.hasNotification === true) return;
      item.hasNotification = true;
      saveAssignedItems();
      if (window.SidebarController) syncAssignedItem(item, window.SidebarController);
      window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
      window.requestAnimationFrame(updateAssignedNotificationBadges);
    },
  };
  const assignedModeIcons = {
    overlay: "resource://sitebar/icons/sitebar-overlay-mode.svg",
    native: "resource://sitebar/icons/sitebar-native-mode.svg",
  };
  const assignedReloadIcon = "chrome://global/skin/icons/reload.svg";
  const assignedPinIcon = "chrome://browser/skin/pin.svg";
  const overlayBoxStyleProperties = [
    "position", "z-index", "top", "right", "bottom", "left", "width", "height",
    "min-width", "max-width", "box-sizing", "margin", "overflow",
    "border-start-start-radius", "border-start-end-radius",
  ];
  let activeAssignedItemId = null;
  let activeAssignedDisplayMode = "native";
  let assignedOverlayLayout = null;
  let assignedResizeState = null;
  const assignedAnimationDuration = 480;
  const assignedMotionEasing = "cubic-bezier(.65, 0, .35, 1)";
  let assignedModeTransitioning = false;
  let assignedCloseTimer = null;
  let assignedCloseAnimation = null;
  let assignedDismissListenerInstalled = false;
  const assignedOutsideClickEvents = new WeakSet();

  function readIconOrder() {
    try {
      const saved = JSON.parse(Services.prefs.getStringPref(iconOrderPref, "[]"));
      return Array.isArray(saved) ? saved.filter(id => typeof id === "string") : [];
    } catch (_error) {
      return [];
    }
  }

  function applySavedIconOrder(controller) {
    const items = controller.toolsAndExtensions;
    const currentIds = [...items.keys()];
    const order = readIconOrder();
    if (!order.length) order.push(...currentIds);

    const seen = new Set(order);
    for (const id of currentIds) {
      if (!seen.has(id)) {
        order.push(id);
        seen.add(id);
      }
    }

    const sortedIds = order.filter(id => items.has(id));
    if (sortedIds.some((id, index) => id !== currentIds[index])) {
      const sortedItems = sortedIds.map(id => [id, items.get(id)]);
      items.clear();
      for (const [id, item] of sortedItems) items.set(id, item);
    }

    const serialized = JSON.stringify(order);
    if (Services.prefs.getStringPref(iconOrderPref, "") !== serialized) {
      Services.prefs.setStringPref(iconOrderPref, serialized);
    }
  }

  function actionButtonFromEvent(event) {
    for (const element of event.composedPath()) {
      if (
        element?.localName === "moz-button" &&
        element.hasAttribute?.("view") &&
        element.closest?.("button-group.tools-and-extensions.actions-list:not(.overflow-button)")
      ) {
        return element;
      }
    }
    return null;
  }

  function clearDropIndicators(root) {
    for (const button of root.querySelectorAll(
      "moz-button[sitebar-drop-before], moz-button[sitebar-drop-after]"
    )) {
      button.removeAttribute("sitebar-drop-before");
      button.removeAttribute("sitebar-drop-after");
      button.style.removeProperty("box-shadow");
    }
  }

  function clearDragIndicators(root) {
    clearDropIndicators(root);
    for (const button of root.querySelectorAll("moz-button[sitebar-dragging]")) {
      button.removeAttribute("sitebar-dragging");
      button.style.removeProperty("opacity");
    }
  }

  function moveIcon(sourceId, targetId, insertAfter) {
    const controller = window.SidebarController;
    if (!controller?.toolsAndExtensions.has(sourceId) || sourceId === targetId) return;

    const order = readIconOrder();
    for (const id of controller.toolsAndExtensions.keys()) {
      if (!order.includes(id)) order.push(id);
    }
    const sourceIndex = order.indexOf(sourceId);
    if (sourceIndex < 0 || !order.includes(targetId)) return;
    order.splice(sourceIndex, 1);
    const targetIndex = order.indexOf(targetId);
    order.splice(targetIndex + (insertAfter ? 1 : 0), 0, sourceId);
    Services.prefs.setStringPref(iconOrderPref, JSON.stringify(order));
    applySavedIconOrder(controller);
    window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
  }

  function installIconDragging(root) {
    if (dragRoots.has(root)) return;
    dragRoots.add(root);

    root.addEventListener("dragstart", event => {
      const button = actionButtonFromEvent(event);
      const view = button?.getAttribute("view");
      if (!view || !window.SidebarController.toolsAndExtensions.has(view)) return;
      event.dataTransfer.setData("application/x-sitebar-v2-view", view);
      event.dataTransfer.effectAllowed = "move";
      button.setAttribute("sitebar-dragging", "");
      button.style.setProperty("opacity", "0.55");
    });

    root.addEventListener("dragover", event => {
      if (!event.dataTransfer.types.includes("application/x-sitebar-v2-view")) return;
      const button = actionButtonFromEvent(event);
      if (!button) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      clearDropIndicators(root);
      if (button.hasAttribute("sitebar-dragging")) return;

      const bounds = button.getBoundingClientRect();
      const insertBefore = event.clientY < bounds.top + bounds.height / 2;
      button.setAttribute(insertBefore ? "sitebar-drop-before" : "sitebar-drop-after", "");
      button.style.setProperty(
        "box-shadow",
        insertBefore
          ? "inset 0 4px 0 var(--focus-outline-color, Highlight)"
          : "inset 0 -4px 0 var(--focus-outline-color, Highlight)"
      );
    });

    root.addEventListener("drop", event => {
      const sourceId = event.dataTransfer.getData("application/x-sitebar-v2-view");
      const target = actionButtonFromEvent(event);
      const targetId = target?.getAttribute("view");
      if (!sourceId || !targetId) return;
      event.preventDefault();
      const bounds = target.getBoundingClientRect();
      moveIcon(sourceId, targetId, event.clientY >= bounds.top + bounds.height / 2);
      clearDragIndicators(root);
    });

    root.addEventListener("dragend", () => clearDragIndicators(root));
  }

  function ensureServicesSection() {
    const sidebarDocument = sidebarBrowser?.contentDocument;
    const customizeRoot = sidebarDocument
      ?.querySelector("sidebar-customize")?.shadowRoot;
    const panel = customizeRoot?.querySelector(".sidebar-panel-scrollable-content");
    const controller = window.SidebarController;
    if (!sidebarDocument || !panel || !controller) return;
    if (!assignedItems.every(item => controller.toolsAndExtensions.has(item.id))) return;

    let section = customizeRoot.querySelector("#sitebar-v2-services-group");
    if (!section) {
      section = sidebarDocument.createElement("moz-fieldset");
      section.id = "sitebar-v2-services-group";
      section.className = "customize-group tools";
      section.label = t("cards");
      section.headingLevel = 3;
      panel.appendChild(section);
    }

    const liveIds = new Set(assignedItems.map(item => item.id));
    for (const checkbox of section.querySelectorAll("moz-checkbox[data-sitebar-assigned-id]")) {
      if (!liveIds.has(checkbox.getAttribute("data-sitebar-assigned-id"))) checkbox.remove();
    }

    for (const item of assignedItems) {
      let checkbox = [...section.querySelectorAll("moz-checkbox[data-sitebar-assigned-id]")]
        .find(control => control.getAttribute("data-sitebar-assigned-id") === item.id);
      if (!checkbox) {
        checkbox = sidebarDocument.createElement("moz-checkbox");
        checkbox.className = "tool";
        checkbox.setAttribute("type", "checkbox");
        checkbox.id = `sitebar-v2-toggle-${item.id}`;
        checkbox.setAttribute("data-sitebar-assigned-id", item.id);
        checkbox.addEventListener("change", () => {
          const tool = controller.toolsAndExtensions.get(item.id);
          const shouldDisable = !checkbox.checked;
          if (tool && tool.disabled !== shouldDisable) {
            controller.toggleTool(item.id);
          }
          window.setTimeout(refreshSidebarCustomization, 0);
        });
        section.appendChild(checkbox);
      }
      checkbox.setAttribute("name", item.name);
      checkbox.setAttribute("iconsrc", assignedIconUrl(item));
      checkbox.setAttribute("label", item.title);
      const tool = controller.toolsAndExtensions.get(item.id);
      if (tool) checkbox.checked = !tool.disabled;
    }

    let settingsSection = customizeRoot.querySelector("#sitebar-v2-settings-group");
    if (!settingsSection) {
      settingsSection = sidebarDocument.createElement("moz-fieldset");
      settingsSection.id = "sitebar-v2-settings-group";
      settingsSection.className = "customize-group tools";
      settingsSection.label = t("settings");
      settingsSection.headingLevel = 3;
      panel.appendChild(settingsSection);
    }

    let notificationsCheckbox = settingsSection.querySelector("#sitebar-v2-site-notifications");
    if (!notificationsCheckbox) {
      notificationsCheckbox = sidebarDocument.createElement("moz-checkbox");
      notificationsCheckbox.className = "tool";
      notificationsCheckbox.setAttribute("type", "checkbox");
      notificationsCheckbox.id = "sitebar-v2-site-notifications";
      notificationsCheckbox.setAttribute("label", t("web-notifications"));
      notificationsCheckbox.addEventListener("change", () => {
        setSiteNotificationsEnabled(notificationsCheckbox.checked);
      });
      settingsSection.appendChild(notificationsCheckbox);
    }
    notificationsCheckbox.checked = areSiteNotificationsEnabled();
  }

  function refreshSidebarCustomization() {
    hideVerticalTabsSetting();
    ensureServicesSection();
  }

  function setToolNameEnabled(name, enabled) {
    const pref = "sidebar.main.tools";
    const names = Services.prefs.getStringPref(pref, "").split(",").filter(Boolean);
    const next = enabled
      ? [...names, ...(names.includes(name) ? [] : [name])]
      : names.filter(value => value !== name);
    if (next.join(",") !== names.join(",")) {
      Services.prefs.setStringPref(pref, next.join(","));
    }
  }

  function assignedPanelUrl(item) {
    const raw = String(item.url || "").trim();
    if (!raw) return `about:blank#${item.id}`;

    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (error) {}
    return null;
  }

  function assignedTitleFallback(url, fallback = t("card")) {
    const pageUrl = assignedPanelUrl({ id: "assigned-title", url });
    if (!pageUrl || pageUrl.startsWith("about:blank#")) return fallback || t("card");
    try {
      return new URL(pageUrl).hostname.replace(/^www\./i, "") || fallback;
    } catch (_error) {
      return fallback || t("card");
    }
  }

  function getAssignedPanelBrowser(item, controller) {
    let browser = assignedPanelBrowsers.get(item.id);
    if (browser?.isConnected) return browser;
    if (browser) assignedPanelBrowsers.delete(item.id);

    const stack = controller.browser?.parentElement;
    if (!stack) return null;

    browser = document.createXULElement("browser");
    browser.setAttribute("class", "sitebar-assigned-webview");
    browser.setAttribute("type", "content");
    browser.setAttribute("remote", "true");
    browser.setAttribute("remoteType", "web");
    browser.setAttribute("maychangeremoteness", "true");
    browser.setAttribute("disableglobalhistory", "true");
    browser.setAttribute("disablefullscreen", "true");
    browser.setAttribute("autoscroll", "false");
    browser.setAttribute("tooltip", "aHTMLTooltip");
    browser.setAttribute("contextmenu", "contentAreaContextMenu");
    browser.setAttribute("flex", "1");
    browser.setAttribute("nodefaultsrc", "true");
    browser.setAttribute("hidden", "true");
    stack.appendChild(browser);
    try {
      browser.fullZoom = Number(item.zoom) || 1;
    } catch (_error) {}
    browser.addEventListener("wheel", event => {
      if (!event.ctrlKey || !event.deltaY) return;

      let deltaY = event.deltaY;
      if (event.deltaMode === 1) deltaY *= 40;
      else if (event.deltaMode === 2) deltaY *= 100;

      const currentZoom = Number(browser.fullZoom) || Number(item.zoom) || 1;
      const nextZoom = Math.min(3, Math.max(0.3, currentZoom * Math.pow(1.1, -deltaY / 100)));
      try {
        browser.fullZoom = nextZoom;
      } catch (_error) {
        try { browser.docShell.contentViewer.fullZoom = nextZoom; } catch (_innerError) {}
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      const currentItem = assignedItems.find(entry => entry.id === item.id);
      if (currentItem) {
        currentItem.zoom = nextZoom;
        window.clearTimeout(browser.__siteBarZoomSaveTimer);
        browser.__siteBarZoomSaveTimer = window.setTimeout(() => {
          browser.__siteBarZoomSaveTimer = null;
          if (assignedItems.some(entry => entry.id === item.id)) saveAssignedItems();
        }, 250);
      }
    }, { capture: true, passive: false });
    assignedPanelBrowsers.set(item.id, browser);
    return browser;
  }

  function showAssignedPanel(item, controller, { animateContent = false } = {}) {
    for (const browser of assignedPanelBrowsers.values()) browser.hidden = true;

    const url = assignedPanelUrl(item);
    if (!url || url.startsWith("about:blank#")) {
      controller.browser.hidden = false;
      if (animateContent) animateAssignedPanelContent(controller.browser);
      return;
    }

    const browser = getAssignedPanelBrowser(item, controller);
    if (!browser) {
      controller.browser.hidden = false;
      if (animateContent) animateAssignedPanelContent(controller.browser);
      return;
    }

    controller.browser.hidden = true;
    browser.hidden = false;
    if (animateContent) animateAssignedPanelContent(browser);
    const needsLoad = browser.__siteBarConfiguredUrl !== url;
    observeAssignedPageTitle(item, browser, controller);
    if (needsLoad) {
      browser.loadURI(Services.io.newURI(url), {
        triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
      });
      browser.__siteBarConfiguredUrl = url;
    }
  }

  function animateAssignedPanelContent(browser) {
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    if (!browser?.animate || reduceMotion) return null;
    const slideFrom = sidebarIsOnPhysicalLeft() ? "-8px" : "8px";
    const animation = browser.animate([
      { opacity: 0, transform: `translateX(${slideFrom})` },
      { opacity: 1, transform: "translateX(0)" },
    ], {
      duration: 340,
      easing: "cubic-bezier(.22, 1, .36, 1)",
      fill: "both",
    });
    animation.onfinish = () => animation.cancel();
    return animation;
  }

  function captureInlineStyles(element, properties) {
    return new Map(properties.map(property => [property, {
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    }]));
  }

  function restoreInlineStyles(element, styles) {
    for (const [property, saved] of styles) {
      element.style.removeProperty(property);
      if (saved.value) element.style.setProperty(property, saved.value, saved.priority);
    }
  }

  function getAssignedAnimationDuration() {
    return assignedAnimationDuration;
  }

  function animateAssignedProperties(element, fromStyles, toStyles) {
    if (!element?.animate) return null;
    const toCamelCase = property => property.replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase());
    const from = Object.fromEntries(
      Object.entries(fromStyles).map(([property, value]) => [toCamelCase(property), value])
    );
    const to = Object.fromEntries(
      Object.entries(toStyles).map(([property, value]) => [toCamelCase(property), value])
    );
    return element.animate([from, to], {
      duration: getAssignedAnimationDuration(),
      easing: assignedMotionEasing,
      fill: "both",
    });
  }

  function animateAssignedPanelWidth(panel, fromWidth, toWidth, onFinish = null) {
    const startWidth = Math.max(0, Math.round(fromWidth));
    const endWidth = Math.max(0, Math.round(toWidth));
    const animation = animateAssignedProperties(
      panel,
      { width: `${startWidth}px` },
      { width: `${endWidth}px` }
    );
    if (animation && onFinish) animation.onfinish = () => onFinish(animation);
    return animation;
  }

  function cancelPendingAssignedClose() {
    if (assignedCloseTimer) {
      window.clearTimeout(assignedCloseTimer);
      assignedCloseTimer = null;
    }
    if (assignedCloseAnimation) {
      assignedCloseAnimation.cancel();
      assignedCloseAnimation = null;
    }
  }

  function animateAssignedOverlayPanel(panel, closing = false) {
    if (!panel?.animate) return null;
    const origin = sidebarIsOnPhysicalLeft() ? "left center" : "right center";
    const closedFrame = {
      opacity: 0,
      transform: "scaleX(.96)",
      transformOrigin: origin,
    };
    const openFrame = {
      opacity: 1,
      transform: "scaleX(1)",
      transformOrigin: origin,
    };
    return panel.animate(
      closing ? [openFrame, closedFrame] : [closedFrame, openFrame],
      {
        duration: getAssignedAnimationDuration(),
        easing: assignedMotionEasing,
        fill: closing ? "forwards" : "none",
      }
    );
  }

  function getDefaultAssignedPanelWidth() {
    let width = Services.prefs.getIntPref(defaultPanelWidthPref, 0);
    if (width >= 180) return width;

    try {
      const backupState = JSON.parse(Services.prefs.getStringPref("sidebar.backupState", "{}"));
      width = Number(backupState.panelWidth) || 0;
    } catch (_error) {}
    if (width < 180) {
      const panel = document.getElementById("sidebar-box");
      const computedWidth = panel ? Number.parseFloat(window.getComputedStyle(panel).width) : 0;
      width = panel?.getBoundingClientRect().width || computedWidth || 288;
    }
    width = Math.max(180, Math.round(width));
    Services.prefs.setIntPref(defaultPanelWidthPref, width);
    return width;
  }

  function boundedAssignedPanelWidth(width) {
    const minimum = 180;
    const maximum = Math.max(minimum, Math.floor(window.innerWidth * 0.75));
    return Math.max(minimum, Math.min(maximum, Math.round(Number(width) || minimum)));
  }

  function ensureAssignedItemWidth(item) {
    if (!Number.isFinite(item.panelWidth) || item.panelWidth < 180) {
      item.panelWidth = getDefaultAssignedPanelWidth();
      saveAssignedItems();
    }
    return item.panelWidth;
  }

  function sidebarIsOnPhysicalLeft() {
    const atStart = Services.prefs.getBoolPref("sidebar.position_start", true);
    const rtl = window.getComputedStyle(document.documentElement).direction === "rtl";
    return atStart !== rtl;
  }

  function updateAssignedResizeGrip(item) {
    const grip = document.getElementById("sitebar-assigned-resize-grip");
    if (!grip || !item) return;
    const atStart = Services.prefs.getBoolPref("sidebar.position_start", true);
    if (atStart) {
      grip.style.removeProperty("inset-inline-start");
      grip.style.setProperty("inset-inline-end", "0");
    } else {
      grip.style.removeProperty("inset-inline-end");
      grip.style.setProperty("inset-inline-start", "0");
    }
    grip.setAttribute("aria-valuenow", String(Math.round(item.panelWidth)));
    grip.setAttribute("aria-valuemax", String(boundedAssignedPanelWidth(window.innerWidth)));
  }

  function setAssignedPanelWidth(item, width, persist = true) {
    const panel = document.getElementById("sidebar-box");
    if (!panel || !item) return;

    const nextWidth = boundedAssignedPanelWidth(width);
    item.panelWidth = nextWidth;
    const priority = assignedOverlayLayout ? "important" : "";
    panel.style.setProperty("width", `${nextWidth}px`, priority);
    panel.style.setProperty("min-width", "180px", priority);

    if (assignedOverlayLayout) {
      const delta = nextWidth - assignedOverlayLayout.width;
      if (!sidebarIsOnPhysicalLeft()) {
        assignedOverlayLayout.left -= delta;
        panel.style.setProperty("left", `${assignedOverlayLayout.left}px`, "important");
      }
      assignedOverlayLayout.width = nextWidth;
    }

    updateAssignedResizeGrip(item);
    if (persist) saveAssignedItems();
  }

  function ensureAssignedResizeGrip(panel) {
    let grip = panel.querySelector("#sitebar-assigned-resize-grip");
    if (grip) return grip;

    grip = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    grip.id = "sitebar-assigned-resize-grip";
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-orientation", "vertical");
    grip.setAttribute("aria-label", t("resize-card"));
    grip.setAttribute("aria-valuemin", "180");
    grip.tabIndex = 0;
    grip.style.cssText = "position:absolute;inset-block-start:40px;inset-block-end:0;inline-size:8px;z-index:101;cursor:ew-resize;touch-action:none;background:transparent;border:0;box-sizing:border-box;";
    grip.setAttribute("title", t("drag-resize"));
    grip.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
      if (!item) return;

      event.preventDefault();
      const pointerId = event.pointerId;
      const initialX = event.clientX;
      const initialWidth = panel.getBoundingClientRect().width || item.panelWidth;
      const direction = sidebarIsOnPhysicalLeft() ? 1 : -1;
      grip.setPointerCapture(pointerId);

      const finish = endEvent => {
        if (endEvent.pointerId !== pointerId) return;
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", finish);
        grip.removeEventListener("pointercancel", finish);
        if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
        setAssignedPanelWidth(item, panel.getBoundingClientRect().width, true);
      };
      const move = moveEvent => {
        if (moveEvent.pointerId !== pointerId) return;
        setAssignedPanelWidth(
          item,
          initialWidth + direction * (moveEvent.clientX - initialX),
          false
        );
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", finish);
      grip.addEventListener("pointercancel", finish);
    });
    grip.addEventListener("keydown", event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
      if (!item) return;
      event.preventDefault();
      const increaseKey = sidebarIsOnPhysicalLeft() ? "ArrowRight" : "ArrowLeft";
      const delta = event.key === increaseKey ? 16 : -16;
      setAssignedPanelWidth(item, panel.getBoundingClientRect().width + delta, true);
    });
    panel.appendChild(grip);
    return grip;
  }

  function setupAssignedResize(item, { preserveCurrentWidth = false } = {}) {
    const panel = document.getElementById("sidebar-box");
    const splitter = document.getElementById("sidebar-splitter");
    if (!panel) return;

    if (!assignedResizeState) {
      assignedResizeState = {
        panel,
        splitter,
        panelStyles: captureInlineStyles(panel, [
          "position", "width", "min-width", "overflow",
        ]),
        splitterStyles: splitter ? captureInlineStyles(splitter, ["display", "pointer-events"]) : null,
      };
    }
    panel.style.setProperty("position", assignedOverlayLayout ? "absolute" : "relative", "important");
    panel.style.setProperty("overflow", "hidden", "important");
    if (splitter) {
      if (assignedOverlayLayout) splitter.style.setProperty("display", "none", "important");
      else {
        splitter.style.removeProperty("display");
        splitter.style.setProperty("pointer-events", "none", "important");
      }
    }
    ensureAssignedItemWidth(item);
    ensureAssignedResizeGrip(panel);
    updateAssignedResizeGrip(item);
    if (!preserveCurrentWidth) setAssignedPanelWidth(item, item.panelWidth, false);
  }

  function cleanupAssignedResize() {
    const state = assignedResizeState;
    if (!state) return;
    state.panel.querySelector("#sitebar-assigned-resize-grip")?.remove();
    restoreInlineStyles(state.panel, state.panelStyles);
    if (state.splitter && state.splitterStyles) {
      restoreInlineStyles(state.splitter, state.splitterStyles);
    }
    assignedResizeState = null;
  }

  function enterAssignedOverlayMode({ animate = false } = {}) {
    if (assignedOverlayLayout) return true;

    const panel = document.getElementById("sidebar-box");
    const browserArea = document.getElementById("browser");
    const splitter = document.getElementById("sidebar-splitter");
    const tabContent = document.getElementById("tabbrowser-tabbox");
    if (!panel || !browserArea) return false;

    const panelRect = panel.getBoundingClientRect();
    const browserRect = browserArea.getBoundingClientRect();
    if (panelRect.width < 1 || panelRect.height < 1) return false;

    const marginProperty = sidebarIsOnPhysicalLeft() ? "margin-left" : "margin-right";
    const baseMargin = tabContent
      ? Number.parseFloat(window.getComputedStyle(tabContent).getPropertyValue(marginProperty)) || 0
      : 0;
    assignedOverlayLayout = {
      panel,
      browserArea,
      splitter,
      tabContent,
      tabContentMarginProperty: marginProperty,
      tabContentBaseMargin: baseMargin,
      panelStyles: captureInlineStyles(panel, overlayBoxStyleProperties),
      browserStyles: captureInlineStyles(browserArea, ["position"]),
      tabContentStyles: tabContent ? captureInlineStyles(tabContent, [marginProperty]) : null,
      splitterStyles: splitter ? captureInlineStyles(splitter, ["display"]) : null,
      left: panelRect.left - browserRect.left,
      top: panelRect.top - browserRect.top,
      bottom: browserRect.bottom - panelRect.bottom,
      width: panelRect.width,
      panelWidthAnimation: null,
    };

    if (animate && tabContent) {
      tabContent.style.setProperty(
        marginProperty,
        `${baseMargin + panelRect.width}px`
      );
      tabContent.getBoundingClientRect();
    }

    browserArea.style.setProperty("position", "relative", "important");
    panel.setAttribute("sitebar-assigned-overlay", "true");
    panel.style.setProperty("border-start-start-radius", "0", "important");
    panel.style.setProperty("border-start-end-radius", "0", "important");
    panel.style.setProperty("position", "absolute", "important");
    panel.style.setProperty("z-index", "100", "important");
    panel.style.setProperty("top", `${assignedOverlayLayout.top}px`, "important");
    panel.style.setProperty("right", "auto", "important");
    panel.style.setProperty("bottom", `${assignedOverlayLayout.bottom}px`, "important");
    panel.style.setProperty("left", `${assignedOverlayLayout.left}px`, "important");
    panel.style.setProperty("width", `${assignedOverlayLayout.width}px`, "important");
    panel.style.setProperty("height", "auto", "important");
    panel.style.setProperty("min-width", "0", "important");
    panel.style.setProperty("max-width", "75vw", "important");
    panel.style.setProperty("box-sizing", "border-box", "important");
    panel.style.setProperty("margin", "0", "important");
    if (splitter) splitter.style.setProperty("display", "none", "important");

    if (animate && tabContent) {
      const layout = assignedOverlayLayout;
      layout.tabContentAnimation = animateAssignedProperties(
        tabContent,
        { [marginProperty]: `${baseMargin + panelRect.width}px` },
        { [marginProperty]: `${baseMargin}px` }
      );
      if (layout.tabContentAnimation) {
        layout.tabContentAnimation.onfinish = () => {
          if (assignedOverlayLayout !== layout) return;
          restoreInlineStyles(tabContent, layout.tabContentStyles);
          layout.tabContentAnimation.cancel();
          layout.tabContentAnimation = null;
        };
      } else {
        restoreInlineStyles(tabContent, layout.tabContentStyles);
      }
    }
    return true;
  }

  function animateAssignedOverlayGeometry(layout, fromWidth, toWidth, fromLeft, toLeft) {
    if (!layout?.panel?.animate) return null;
    layout.panelWidthAnimation?.cancel();
    layout.panel.style.setProperty("width", `${fromWidth}px`);
    layout.panel.style.setProperty("left", `${fromLeft}px`);
    const animation = layout.panel.animate([
      { width: `${fromWidth}px`, left: `${fromLeft}px` },
      { width: `${toWidth}px`, left: `${toLeft}px` },
    ], {
      duration: getAssignedAnimationDuration(),
      easing: assignedMotionEasing,
      fill: "both",
    });
    layout.panelWidthAnimation = animation;
    animation.onfinish = () => {
      if (assignedOverlayLayout !== layout) return;
      layout.panel.style.setProperty("width", `${toWidth}px`, "important");
      layout.panel.style.setProperty("left", `${toLeft}px`, "important");
      animation.cancel();
      layout.panelWidthAnimation = null;
    };
    return animation;
  }

  function exitAssignedOverlayMode({ animate = false, targetWidth = null } = {}) {
    const layout = assignedOverlayLayout;
    if (!layout) return;

    const previousWidth = layout.width;
    const nextWidth = targetWidth == null
      ? previousWidth
      : boundedAssignedPanelWidth(targetWidth);
    if (Math.abs(nextWidth - previousWidth) > 1) {
      const delta = nextWidth - previousWidth;
      const previousLeft = layout.left;
      if (!sidebarIsOnPhysicalLeft()) layout.left -= delta;
      layout.width = nextWidth;
      if (animate && layout.panel.animate) {
        animateAssignedOverlayGeometry(layout, previousWidth, nextWidth, previousLeft, layout.left);
      } else {
        layout.panel.style.setProperty("width", `${nextWidth}px`, "important");
        layout.panel.style.setProperty("left", `${layout.left}px`, "important");
      }
    }

    const finish = () => {
      if (assignedOverlayLayout !== layout) return;
      layout.panel.removeAttribute("sitebar-assigned-overlay");
      restoreInlineStyles(layout.panel, layout.panelStyles);
      restoreInlineStyles(layout.browserArea, layout.browserStyles);
      if (layout.splitter && layout.splitterStyles) {
        restoreInlineStyles(layout.splitter, layout.splitterStyles);
      }
      if (layout.tabContent && layout.tabContentStyles) {
        restoreInlineStyles(layout.tabContent, layout.tabContentStyles);
      }
      if (layout.tabContentAnimation) {
        layout.tabContentAnimation.cancel();
        layout.tabContentAnimation = null;
      }
      if (layout.panelWidthAnimation) {
        layout.panelWidthAnimation.cancel();
        layout.panelWidthAnimation = null;
      }
      assignedOverlayLayout = null;
      const activeItem = assignedItems.find(item => item.id === activeAssignedItemId);
      if (activeItem) setAssignedPanelWidth(activeItem, activeItem.panelWidth, false);
    };

    if (animate && layout.tabContent) {
      layout.tabContentAnimation?.cancel();
      layout.tabContentAnimation = null;
      layout.tabContent.style.setProperty(
        layout.tabContentMarginProperty,
        `${layout.tabContentBaseMargin}px`
      );
      layout.tabContent.getBoundingClientRect();
      layout.tabContentAnimation = animateAssignedProperties(
        layout.tabContent,
        { [layout.tabContentMarginProperty]: `${layout.tabContentBaseMargin}px` },
        {
          [layout.tabContentMarginProperty]: `${layout.tabContentBaseMargin + layout.width}px`,
        }
      );
      if (layout.tabContentAnimation) {
        layout.tabContentAnimation.onfinish = finish;
      } else if (layout.panelWidthAnimation) {
        layout.panelWidthAnimation.onfinish = finish;
      } else {
        finish();
      }
      return;
    }

    finish();
  }

  function animateAssignedOverlayWidth(item, targetWidth) {
    const layout = assignedOverlayLayout;
    if (!layout || !item) return null;
    const startWidth = layout.width;
    const endWidth = boundedAssignedPanelWidth(targetWidth);
    if (Math.abs(endWidth - startWidth) <= 1) return null;

    const delta = endWidth - startWidth;
    const startLeft = layout.left;
    if (!sidebarIsOnPhysicalLeft()) layout.left -= delta;
    layout.width = endWidth;
    const animation = animateAssignedOverlayGeometry(layout, startWidth, endWidth, startLeft, layout.left);
    updateAssignedResizeGrip(item);
    if (animation) animation.onfinish = () => {
      if (assignedOverlayLayout !== layout) return;
      setAssignedPanelWidth(item, endWidth, false);
      animation.cancel();
      layout.panelWidthAnimation = null;
    };
    return animation;
  }

  function updateAssignedModeButton() {
    const button = document
      .getElementById("sidebar-panel-header")
      ?.shadowRoot?.querySelector("#sitebar-assigned-mode-toggle");
    if (!button) return;

    const overlayMode = activeAssignedDisplayMode === "overlay";
    const label = overlayMode ? t("switch-native") : t("switch-overlay");
    button.setAttribute("iconsrc", assignedModeIcons[overlayMode ? "native" : "overlay"]);
    button.setAttribute("tooltiptext", label);
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.disabled = assignedModeTransitioning;
  }

  function updateAssignedPinButton() {
    const button = document
      .getElementById("sidebar-panel-header")
      ?.shadowRoot?.querySelector("#sitebar-assigned-pin-toggle");
    const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
    if (!button || !item) return;

    const pinned = item.pinned === true;
    const label = pinned ? t("unpin-card") : t("pin-card");
    button.setAttribute("iconsrc", assignedPinIcon);
    button.setAttribute("aria-pressed", String(pinned));
    button.setAttribute("data-pinned", String(pinned));
    button.setAttribute("tooltiptext", label);
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
  }

  function toggleActiveAssignedPin() {
    if (activeAssignedDisplayMode !== "overlay") return;
    const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
    if (!item) return;
    item.pinned = item.pinned !== true;
    saveAssignedItems();
    updateAssignedPinButton();
  }

  function reloadActiveAssignedPanel() {
    if (!activeAssignedItemId) return;
    const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
    if (!item) return;

    let browser = assignedPanelBrowsers.get(item.id);
    if (!browser?.isConnected) {
      assignedPanelBrowsers.delete(item.id);
      browser = window.SidebarController?.browser;
    }
    const url = assignedPanelUrl(item) || `about:blank#${item.id}`;
    if (!browser?.loadURI) return;

    try {
      browser.loadURI(Services.io.newURI(url), {
        triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
      });
      browser.__siteBarConfiguredUrl = url;
    } catch (error) {
      console.error(t("restore-error"), error);
    }
  }

  function setAssignedPanelMode(mode) {
    if (!activeAssignedItemId || assignedModeTransitioning) return;
    const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
    if (!item) return;

    if (mode === "overlay") {
      if (!enterAssignedOverlayMode({ animate: true })) return;
      activeAssignedDisplayMode = "overlay";
    } else {
      exitAssignedOverlayMode({ animate: true });
      activeAssignedDisplayMode = "native";
    }
    assignedModeTransitioning = true;
    window.setTimeout(() => {
      assignedModeTransitioning = false;
      updateAssignedModeButton();
    }, getAssignedAnimationDuration() + 60);
    item.panelMode = activeAssignedDisplayMode;
    saveAssignedItems();
    updateAssignedModeButton();
    window.setTimeout(ensureAssignedModeButton, 0);
  }

  const compactHeaderStyleRoots = new WeakSet();
  const compactHeaderButtonAttributes = new WeakMap();

  function applyCompactHeaderButtonStyle(button) {
    if (!button) return;
    if (!compactHeaderButtonAttributes.has(button)) {
      compactHeaderButtonAttributes.set(button, {
        type: button.getAttribute("type"),
        size: button.getAttribute("size"),
      });
    }
    button.setAttribute("type", "icon ghost");
    button.setAttribute("size", "small");
  }

  function restoreCompactHeaderButtonStyle(button) {
    const saved = button && compactHeaderButtonAttributes.get(button);
    if (!saved) return;
    for (const [attribute, value] of Object.entries(saved)) {
      if (value === null) button.removeAttribute(attribute);
      else button.setAttribute(attribute, value);
    }
    compactHeaderButtonAttributes.delete(button);
  }

  function ensureAssignedModeButton() {
    const header = document.getElementById("sidebar-panel-header");
    const root = header?.shadowRoot;
    const existing = root?.querySelector("#sitebar-assigned-mode-toggle");
    const existingReload = root?.querySelector("#sitebar-assigned-reload-button");
    const existingPin = root?.querySelector("#sitebar-assigned-pin-toggle");
    const heading = root?.querySelector(".sidebar-panel-heading");
    const closeButton = heading?.querySelector(
      "moz-button:not([data-sitebar-mode-toggle]):not([data-sitebar-reload]):not([data-sitebar-pin])"
    );
    if (!header?.hasAttribute("sitebar-compact") || !activeAssignedItemId) {
      existing?.remove();
      existingReload?.remove();
      existingPin?.remove();
      restoreCompactHeaderButtonStyle(closeButton);
      return;
    }

    if (!heading || !closeButton) return;
    applyCompactHeaderButtonStyle(closeButton);

    let button = existing;
    if (!button) {
      button = document.createElement("moz-button");
      button.id = "sitebar-assigned-mode-toggle";
      button.setAttribute("data-sitebar-mode-toggle", "true");
      button.setAttribute("type", "icon ghost");
      button.setAttribute("size", "small");
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        setAssignedPanelMode(
          activeAssignedDisplayMode === "native" ? "overlay" : "native"
        );
      });
    }

    let reloadButton = existingReload;
    if (!reloadButton) {
      reloadButton = document.createElement("moz-button");
      reloadButton.id = "sitebar-assigned-reload-button";
      reloadButton.setAttribute("data-sitebar-reload", "true");
      reloadButton.setAttribute("type", "icon ghost");
      reloadButton.setAttribute("size", "small");
      reloadButton.setAttribute("iconsrc", assignedReloadIcon);
      reloadButton.setAttribute("tooltiptext", t("refresh-card"));
      reloadButton.setAttribute("aria-label", t("refresh-card"));
      reloadButton.setAttribute("title", t("refresh-card"));
      reloadButton.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        reloadActiveAssignedPanel();
      });
    }

    let pinButton = null;
    if (activeAssignedDisplayMode === "overlay") {
      pinButton = existingPin || document.createElement("moz-button");
      pinButton.id = "sitebar-assigned-pin-toggle";
      pinButton.setAttribute("data-sitebar-pin", "true");
      pinButton.setAttribute("type", "icon ghost");
      pinButton.setAttribute("size", "small");
      if (!existingPin) {
        pinButton.addEventListener("click", event => {
          event.preventDefault();
          event.stopPropagation();
          toggleActiveAssignedPin();
        });
      }
    } else {
      existingPin?.remove();
    }

    const controls = sidebarIsOnPhysicalLeft()
      ? [...(pinButton ? [pinButton] : []), button, reloadButton, closeButton]
      : [closeButton, reloadButton, button, ...(pinButton ? [pinButton] : [])];
    for (const control of controls) heading.appendChild(control);
    updateAssignedModeButton();
    updateAssignedPinButton();
  }

  function setAssignedPanelHeaderCompact(compact) {
    const header = document.getElementById("sidebar-panel-header");
    const root = header?.shadowRoot;
    if (!header || !root) return;

    if (!compactHeaderStyleRoots.has(root)) {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`
          :host([sitebar-compact]) {
            box-sizing: border-box !important;
            block-size: 40px !important;
            min-block-size: 40px !important;
            max-block-size: 40px !important;
            padding-block: 0 !important;
            padding-inline: 4px !important;
          }
          :host([sitebar-compact]) .sidebar-panel-heading {
            box-sizing: border-box !important;
            block-size: 40px !important;
            min-block-size: 40px !important;
            padding: 0 !important;
            margin: 0 !important;
            justify-content: flex-start !important;
            align-items: center !important;
            gap: 4px !important;
            font-size: 12px !important;
          }
          :host([sitebar-compact][sitebar-panel-start]) .sidebar-panel-heading {
            justify-content: flex-end !important;
          }
          :host([sitebar-compact]) .sidebar-panel-title,
          :host([sitebar-compact]) sidebar-panel-switcher {
            display: none !important;
          }
          :host([sitebar-compact]) .sidebar-panel-heading > moz-button {
            box-sizing: border-box !important;
            inline-size: 32px !important;
            min-inline-size: 32px !important;
            block-size: 32px !important;
            min-block-size: 32px !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          :host([sitebar-compact]) .sidebar-panel-heading > moz-button[data-sitebar-pin][data-pinned="true"] {
            color: var(--button-primary-background-color, var(--toolbar-color)) !important;
          }
        `);
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        compactHeaderStyleRoots.add(root);
      } catch (_error) {}
    }

    if (compact) {
      header.setAttribute("sitebar-compact", "true");
      if (Services.prefs.getBoolPref("sidebar.position_start", false)) {
        header.setAttribute("sitebar-panel-start", "true");
      } else {
        header.removeAttribute("sitebar-panel-start");
      }
      window.setTimeout(ensureAssignedModeButton, 0);
    } else {
      header.removeAttribute("sitebar-compact");
      header.removeAttribute("sitebar-panel-start");
      root.querySelector("#sitebar-assigned-mode-toggle")?.remove();
      root.querySelector("#sitebar-assigned-reload-button")?.remove();
      root.querySelector("#sitebar-assigned-pin-toggle")?.remove();
      const heading = root.querySelector(".sidebar-panel-heading");
      const closeButton = heading?.querySelector(
        "moz-button:not([data-sitebar-mode-toggle]):not([data-sitebar-reload]):not([data-sitebar-pin])"
      );
      restoreCompactHeaderButtonStyle(closeButton);
    }
  }

  function syncAssignedItem(item, controller, enabledTools = null) {
    const iconUrl = assignedIconUrl(item);
    const sidebar = controller.sidebars.get(item.id) || { visible: true };
    Object.assign(sidebar, {
      name: item.name,
      title: item.title,
      label: item.title,
      // Firefox's built-in sidebar browser is for privileged built-in panels.
      // Web content is hosted in a dedicated content browser below.
      url: `about:blank#${item.id}`,
      iconUrl,
      visible: true,
    });
    controller.sidebars.set(item.id, sidebar);

    const tool = controller.toolsAndExtensions.get(item.id) || {};
    Object.assign(tool, {
      commandID: item.id,
      view: item.id,
      name: item.name,
      tooltiptext: item.title,
      iconUrl,
      disabled: enabledTools ? !enabledTools.has(item.name) : !!tool.disabled,
      hidden: false,
      attention: false,
    });
    controller.toolsAndExtensions.set(item.id, tool);
  }

  function observeAssignedPageTitle(item, browser, controller) {
    if (!browser.__siteBarTitleObserverInstalled) {
      browser.__siteBarTitleObserverInstalled = true;
      const updateTitle = () => {
        const currentItem = assignedItems.find(entry => entry.id === item.id);
        if (!currentItem || currentItem.titleMode !== "page" || browser.webProgress?.isLoadingDocument) return;
        if (!browser.__siteBarConfiguredUrl || browser.__siteBarConfiguredUrl !== assignedPanelUrl(currentItem)) return;
        const pageTitle = String(browser.contentTitle || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 120);
        if (!pageTitle || currentItem.title === pageTitle) return;
        currentItem.title = pageTitle;
        saveAssignedItems();
        syncAssignedItem(currentItem, controller);
        window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
      };
      browser.addEventListener("DOMTitleChanged", updateTitle, true);
      browser.addEventListener("pageshow", updateTitle, true);
    }
    if (!browser.webProgress?.isLoadingDocument) {
      const pageTitle = String(browser.contentTitle || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
      if (pageTitle && item.titleMode === "page" && browser.__siteBarConfiguredUrl === assignedPanelUrl(item) && item.title !== pageTitle) {
        item.title = pageTitle;
        saveAssignedItems();
        syncAssignedItem(item, controller);
        window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
      }
    }
  }

  function syncAddAssignedTool(controller, enabledTools) {
    const sidebar = controller.sidebars.get(addAssignedTool.id) || { visible: true };
    Object.assign(sidebar, {
      name: addAssignedTool.name,
      title: addAssignedTool.title,
      label: addAssignedTool.title,
      url: "about:blank",
      iconUrl: addAssignedTool.iconUrl,
      visible: true,
    });
    controller.sidebars.set(addAssignedTool.id, sidebar);

    const tool = controller.toolsAndExtensions.get(addAssignedTool.id) || {};
    Object.assign(tool, {
      commandID: addAssignedTool.id,
      view: addAssignedTool.id,
      name: addAssignedTool.name,
      tooltiptext: addAssignedTool.title,
      iconUrl: addAssignedTool.iconUrl,
      disabled: !enabledTools.has(addAssignedTool.name),
      hidden: false,
      attention: false,
    });
    controller.toolsAndExtensions.set(addAssignedTool.id, tool);
  }

  function promptAssignedItem(itemId = null) {
    const item = itemId ? assignedItems.find(entry => entry.id === itemId) : null;
    if (itemId && !item) return;
    if (document.getElementById("sitebar-assigned-dialog-backdrop")) return;

    const htmlNamespace = "http://www.w3.org/1999/xhtml";
    const createHtml = tag => document.createElementNS(htmlNamespace, tag);
    const overlay = createHtml("div");
    overlay.id = "sitebar-assigned-dialog-backdrop";
    overlay.setAttribute("role", "presentation");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:rgba(0,0,0,.38);";

    const form = createHtml("form");
    form.setAttribute("role", "dialog");
    form.setAttribute("aria-modal", "true");
    form.setAttribute("aria-labelledby", "sitebar-assigned-dialog-title");
    form.style.cssText = "box-sizing:border-box;width:min(440px,calc(100vw - 32px));display:grid;gap:16px;padding:22px;border:1px solid var(--panel-separator-color,rgba(0,0,0,.2));border-radius:12px;background:var(--arrowpanel-background,Canvas);color:var(--arrowpanel-color,CanvasText);box-shadow:0 12px 40px rgba(0,0,0,.3);font:message-box;";

    const heading = createHtml("h2");
    heading.id = "sitebar-assigned-dialog-title";
    heading.textContent = item ? t("edit-card") : t("add-card");
    heading.style.cssText = "margin:0;font:inherit;font-size:1.2em;font-weight:600;";

    const fieldStyle = "display:grid;gap:6px;";
    const inputStyle = "box-sizing:border-box;width:100%;min-height:36px;padding:8px 10px;border:1px solid var(--input-border-color,GrayText);border-radius:8px;background:var(--input-background-color,Canvas);color:inherit;font:inherit;";
    const nameLabel = createHtml("label");
    nameLabel.style.cssText = fieldStyle;
    const nameCaption = createHtml("span");
    nameCaption.textContent = t("field-name");
    const nameInput = createHtml("input");
    nameInput.type = "text";
    nameInput.maxLength = 120;
    nameInput.value = item?.title || "";
    nameInput.placeholder = t("title-auto");
    nameInput.style.cssText = inputStyle;
    nameLabel.append(nameCaption, nameInput);

    const urlLabel = createHtml("label");
    urlLabel.style.cssText = fieldStyle;
    const urlCaption = createHtml("span");
    urlCaption.textContent = t("field-url");
    const urlInput = createHtml("input");
    urlInput.type = "text";
    urlInput.value = item?.url || "";
    urlInput.placeholder = "https://example.com";
    urlInput.style.cssText = inputStyle;
    urlLabel.append(urlCaption, urlInput);

    const iconLabel = createHtml("label");
    iconLabel.style.cssText = fieldStyle;
    const iconCaption = createHtml("span");
    iconCaption.textContent = t("field-icon");
    const iconChoiceRow = createHtml("div");
    iconChoiceRow.style.cssText = "display:flex;align-items:flex-start;gap:12px;";
    const defaultIconLabel = createHtml("label");
    defaultIconLabel.style.cssText = "box-sizing:border-box;display:flex;align-items:flex-start;gap:8px;flex:0 0 145px;padding-top:7px;cursor:pointer;";
    const defaultIconCheckbox = createHtml("input");
    defaultIconCheckbox.type = "checkbox";
    defaultIconCheckbox.checked = !assignedIconLibraryIds.has(item?.icon);
    defaultIconCheckbox.style.cssText = "margin:2px 0 0;";
    const defaultIconText = createHtml("span");
    defaultIconText.textContent = t("use-page-icon");
    defaultIconLabel.append(defaultIconCheckbox, defaultIconText);

    let selectedCustomIcon = assignedIconLibraryIds.has(item?.icon)
      ? item.icon
      : assignedIconLibrary[0][0];
    const iconGrid = createHtml("div");
    iconGrid.setAttribute("role", "group");
    iconGrid.setAttribute("aria-label", t("choose-icon"));
    iconGrid.style.cssText = "box-sizing:border-box;display:grid;grid-template-columns:repeat(5,32px);grid-auto-rows:32px;gap:4px;flex:1;max-height:148px;overflow:auto;padding:4px;border:1px solid var(--input-border-color,GrayText);border-radius:8px;";
    const iconButtons = new Map();
    const updateIconSelection = () => {
      for (const [iconId, button] of iconButtons) {
        const selected = iconId === selectedCustomIcon;
        button.setAttribute("aria-pressed", String(selected));
        button.style.borderColor = selected
          ? "var(--button-primary-background-color,#0060df)"
          : "transparent";
        button.style.background = selected
          ? "color-mix(in srgb, var(--button-primary-background-color,#0060df) 14%, transparent)"
          : "transparent";
      }
    };
    for (const [iconId, label] of assignedIconLibrary) {
      const button = createHtml("button");
      button.type = "button";
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      button.setAttribute("aria-pressed", "false");
      button.style.cssText = "box-sizing:border-box;display:grid;place-items:center;width:32px;height:32px;padding:4px;border:2px solid transparent;border-radius:7px;background:transparent;color:inherit;cursor:pointer;";
      const image = createHtml("img");
      image.alt = "";
      image.src = `resource://sitebar/icons/sitebar-icon-${iconId}.svg`;
      image.style.cssText = "display:block;width:22px;height:22px;object-fit:contain;pointer-events:none;";
      button.appendChild(image);
      button.addEventListener("click", () => {
        selectedCustomIcon = iconId;
        defaultIconCheckbox.checked = false;
        updateIconSelection();
      });
      iconButtons.set(iconId, button);
      iconGrid.appendChild(button);
    }
    const updateIconGridVisibility = () => {
      iconGrid.hidden = defaultIconCheckbox.checked;
    };
    defaultIconCheckbox.addEventListener("change", updateIconGridVisibility);
    updateIconSelection();
    updateIconGridVisibility();
    iconChoiceRow.append(defaultIconLabel, iconGrid);
    iconLabel.append(iconCaption, iconChoiceRow);

    const actions = createHtml("div");
    actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px;margin-top:4px;";
    const cancel = createHtml("button");
    cancel.type = "button";
    cancel.textContent = t("cancel");
    cancel.style.cssText = "min-height:34px;padding:6px 14px;border:1px solid var(--button-border-color,transparent);border-radius:8px;background:var(--button-background-color,ButtonFace);color:var(--button-text-color,ButtonText);font:inherit;cursor:pointer;";
    const save = createHtml("button");
    save.type = "submit";
    save.textContent = item ? t("save") : t("add-card");
    save.style.cssText = "min-height:34px;padding:6px 14px;border:0;border-radius:8px;background:var(--button-primary-background-color,#0060df);color:var(--button-primary-color,#fff);font:inherit;font-weight:600;cursor:pointer;";
    actions.append(cancel, save);
    form.append(heading, urlLabel, nameLabel, iconLabel, actions);
    overlay.appendChild(form);
    document.documentElement.appendChild(overlay);

    const close = () => overlay.remove();
    cancel.addEventListener("click", close);
    overlay.addEventListener("click", event => {
      if (event.target === overlay) close();
    });
    form.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const enteredUrl = urlInput.value.trim();
      const normalizedUrl = assignedPanelUrl({ id: item?.id || "new", url: enteredUrl });
      if (!normalizedUrl) {
        urlInput.setCustomValidity(t("invalid-url"));
        urlInput.reportValidity();
        return;
      }
      urlInput.setCustomValidity("");
      const savedUrl = enteredUrl ? normalizedUrl : "";
      const enteredTitle = nameInput.value.trim();
      const keepPageTitle = !enteredTitle || (item?.titleMode === "page" && enteredTitle === item.title);
      const titleMode = keepPageTitle ? "page" : "manual";
      const title = keepPageTitle
        ? assignedTitleFallback(savedUrl, item?.title || t("card"))
        : enteredTitle;

      const controller = window.SidebarController;
      if (item) {
        const wasOpen = controller.currentID === item.id;
        const previousOrigin = assignedItemOrigin(item);
        const nextOrigin = assignedItemOrigin({ id: item.id, url: savedUrl });
        item.title = title;
        item.titleMode = titleMode;
        item.url = savedUrl;
        if (previousOrigin !== nextOrigin) item.hasNotification = false;
        item.icon = defaultIconCheckbox.checked ? "page" : normalizeAssignedIcon(selectedCustomIcon);
        item.iconSelectionVersion = 2;
        saveAssignedItems();
        syncAssignedItem(item, controller);
        window.dispatchEvent(new CustomEvent("SidebarItemChanged"));
        if (wasOpen) {
          controller.hide({ dismissPanel: false });
          window.setTimeout(() => controller.show(item.id), 0);
        }
      } else {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const added = {
          id: `viewSiteBarAssigned${suffix}`,
          name: `sitebarv2assigned${suffix}`,
          title,
          titleMode,
          url: savedUrl,
          icon: defaultIconCheckbox.checked ? "page" : normalizeAssignedIcon(selectedCustomIcon),
          iconSelectionVersion: 2,
          panelMode: "native",
          pinned: false,
          hasNotification: false,
          zoom: 1,
        };
        assignedItems.push(added);
        saveAssignedItems();
        setToolNameEnabled(added.name, true);
        const enabledTools = new Set(
          Services.prefs.getStringPref("sidebar.main.tools", "").split(",").filter(Boolean)
        );
        syncAssignedItem(added, controller, enabledTools);
        const order = readIconOrder();
        const addToolIndex = order.indexOf(addAssignedTool.id);
        order.splice(addToolIndex < 0 ? order.length : addToolIndex, 0, added.id);
        Services.prefs.setStringPref(iconOrderPref, JSON.stringify(order));
        applySavedIconOrder(controller);
        window.dispatchEvent(new CustomEvent("SidebarItemAdded"));
      }
      close();
      refreshSidebarCustomization();
    });
    window.setTimeout(() => urlInput.focus(), 0);
  }

  function removeAssignedItem(itemId) {
    const index = assignedItems.findIndex(item => item.id === itemId);
    if (index < 0) return;
    const item = assignedItems[index];
    if (!Services.prompt.confirm(window, t("remove-card"), t("confirm-delete", { title: item.title }))) return;

    const controller = window.SidebarController;
    if (controller.currentID === item.id) controller.hide({ dismissPanel: false });
    assignedPanelBrowsers.get(item.id)?.remove();
    assignedPanelBrowsers.delete(item.id);
    assignedItems.splice(index, 1);
    saveAssignedItems();
    controller.sidebars.delete(item.id);
    controller.toolsAndExtensions.delete(item.id);
    setToolNameEnabled(item.name, false);
    Services.prefs.setStringPref(
      iconOrderPref,
      JSON.stringify(readIconOrder().filter(id => id !== item.id))
    );
    window.dispatchEvent(new CustomEvent("SidebarItemRemoved"));
    refreshSidebarCustomization();
  }

  function installAssignedContextMenu(launcher) {
    const menu = document.getElementById("sidebar-context-menu");
    const container = document.getElementById("sidebar-container");
    if (!menu || !container || menu.__siteBarAssignedMenuInstalled) return;
    menu.__siteBarAssignedMenuInstalled = true;

    const edit = document.createXULElement("menuitem");
    edit.id = "sitebar-assigned-edit";
    edit.setAttribute("label", t("edit-menu"));
    edit.hidden = true;
    const remove = document.createXULElement("menuitem");
    remove.id = "sitebar-assigned-remove";
    remove.setAttribute("label", t("remove-card"));
    remove.hidden = true;
    menu.insertBefore(remove, menu.firstChild);
    menu.insertBefore(edit, menu.firstChild);

    let activeItemId = null;
    edit.addEventListener("command", () => {
      const id = activeItemId;
      activeItemId = null;
      if (id) promptAssignedItem(id);
    });
    remove.addEventListener("command", () => {
      const id = activeItemId;
      activeItemId = null;
      if (id) removeAssignedItem(id);
    });
    menu.addEventListener("popuphidden", () => {
      edit.hidden = true;
      remove.hidden = true;
    });

    container.addEventListener("contextmenu", event => {
      const button = actionButtonFromEvent(event);
      const itemId = button?.getAttribute("view");
      if (!assignedItems.some(item => item.id === itemId)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      activeItemId = itemId;
      launcher.contextMenuTarget = button;
      launcher.hideExistingMenuItem();
      edit.hidden = false;
      remove.hidden = false;
      menu.openPopupAtScreen(event.screenX, event.screenY, true);
    }, true);
  }

  function installAssignedOverlayDismissListener() {
    if (assignedDismissListenerInstalled) return;
    assignedDismissListenerInstalled = true;

    const dismissOnOutsideClick = event => {
      if (assignedOutsideClickEvents.has(event)) return;
      assignedOutsideClickEvents.add(event);
      if (activeAssignedDisplayMode !== "overlay" || !activeAssignedItemId) return;

      const item = assignedItems.find(entry => entry.id === activeAssignedItemId);
      if (!item || item.pinned === true) return;

      const panel = document.getElementById("sidebar-box");
      const path = event.composedPath?.() || [];
      if (panel && (path.includes(panel) || panel.contains(event.target))) return;
      window.SidebarController?.hide();
    };

    const observedBrowsers = new Set();
    const observeBrowser = browser => {
      if (!browser || observedBrowsers.has(browser)) return;
      observedBrowsers.add(browser);
      browser.addEventListener("click", dismissOnOutsideClick, true);
    };
    for (const browser of window.gBrowser?.browsers || []) observeBrowser(browser);
    const tabContainer = window.gBrowser?.tabContainer;
    const observeNewTab = event => {
      const tab = event.target;
      const browser = tab?.linkedBrowser;
      if (browser) observeBrowser(browser);
      else window.setTimeout(() => observeBrowser(tab?.linkedBrowser), 0);
    };
    tabContainer?.addEventListener("TabOpen", observeNewTab);
    window.addEventListener("click", dismissOnOutsideClick, true);
    document.getElementById("browser")?.addEventListener("click", dismissOnOutsideClick, true);
    document.getElementById("tabbrowser-tabbox")?.addEventListener("click", dismissOnOutsideClick, true);
    window.addEventListener("unload", () => {
      window.removeEventListener("click", dismissOnOutsideClick, true);
      document.getElementById("browser")?.removeEventListener("click", dismissOnOutsideClick, true);
      document.getElementById("tabbrowser-tabbox")?.removeEventListener("click", dismissOnOutsideClick, true);
      tabContainer?.removeEventListener("TabOpen", observeNewTab);
      for (const browser of observedBrowsers) {
        browser.removeEventListener("click", dismissOnOutsideClick, true);
      }
    }, { once: true });
  }

  function installAssignedToolbarActions(launcher) {
    if (launcher.__siteBarAssignedActionsInstalled) return;
    launcher.__siteBarAssignedActionsInstalled = true;
    installAssignedNotificationBadgeStyle(launcher);
    if (areSiteNotificationsEnabled()) setSiteNotificationsEnabled(true);
    installAssignedOverlayDismissListener();
    const controller = window.SidebarController;
    if (!controller.__siteBarAssignedPanelViewsInstalled) {
      controller.__siteBarAssignedPanelViewsInstalled = true;
      const originalShowPanel = controller._show.bind(controller);
      controller._show = function (commandID, openType) {
        cancelPendingAssignedClose();
        const panel = document.getElementById("sidebar-box");
        const previousView = this.currentID;
        const currentPanelWidth = panel?.getBoundingClientRect().width || 0;
        const previousPanelWidth = currentPanelWidth;
        const panelWasClosed = !panel || panel.collapsed || panel.hasAttribute("collapsed") || currentPanelWidth < 1;
        const item = assignedItems.find(entry => entry.id === commandID);
        const itemMode = item?.panelMode === "overlay" ? "overlay" : "native";
        const switchingAssignedItem = !!item && !!activeAssignedItemId && activeAssignedItemId !== item.id;
        const wasOverlay = activeAssignedDisplayMode === "overlay" && !!assignedOverlayLayout;
        const transitionOverlayToNative = switchingAssignedItem && wasOverlay && itemMode === "native" && !panelWasClosed;
        const transitionOverlayToOverlay = switchingAssignedItem && wasOverlay && itemMode === "overlay" && !panelWasClosed;
        const transitionNativeToOverlay = switchingAssignedItem && !wasOverlay && activeAssignedDisplayMode === "native" && itemMode === "overlay" && !panelWasClosed;
        const preserveCurrentWidth = transitionOverlayToNative || transitionOverlayToOverlay || transitionNativeToOverlay;
        let animatePanelWidth = false;
        if (item) {
          if (activeAssignedItemId !== item.id) {
            if (!transitionOverlayToNative && !transitionOverlayToOverlay) {
              exitAssignedOverlayMode();
            }
            activeAssignedItemId = item.id;
            activeAssignedDisplayMode = itemMode;
          }
          animatePanelWidth = previousView !== commandID && !panelWasClosed;
          setupAssignedResize(item, { preserveCurrentWidth });
          if (panelWasClosed && activeAssignedDisplayMode === "native") {
            panel.style.setProperty("width", "0px");
            panel.style.setProperty("min-width", "0px");
            animatePanelWidth = true;
          }
        } else {
          exitAssignedOverlayMode();
          animatePanelWidth = !!activeAssignedItemId && !panelWasClosed;
          cleanupAssignedResize();
          activeAssignedItemId = null;
          activeAssignedDisplayMode = "native";
        }

        const result = originalShowPanel(commandID, openType);
        if (item && panelWasClosed && activeAssignedDisplayMode === "native") {
          panel.style.setProperty("width", "0px");
          panel.style.setProperty("min-width", "0px");
          panel.getBoundingClientRect();
        }
        setAssignedPanelHeaderCompact(!!item);
        if (item) {
          showAssignedPanel(item, this, { animateContent: switchingAssignedItem && !panelWasClosed });
          if (activeAssignedDisplayMode === "overlay") {
            enterAssignedOverlayMode({ animate: !assignedOverlayLayout });
            if (panelWasClosed) animateAssignedOverlayPanel(panel);
            else if (transitionOverlayToOverlay || transitionNativeToOverlay) {
              animateAssignedOverlayWidth(item, item.panelWidth);
            }
          } else if (transitionOverlayToNative) {
            exitAssignedOverlayMode({ animate: true, targetWidth: item.panelWidth });
          } else if (panelWasClosed) {
            window.requestAnimationFrame(() => {
              window.requestAnimationFrame(() => {
                if (activeAssignedItemId !== item.id || activeAssignedDisplayMode !== "native") return;
                const animation = animateAssignedPanelWidth(
                  panel,
                  0,
                  item.panelWidth,
                  finishedAnimation => {
                    setAssignedPanelWidth(item, item.panelWidth, false);
                    finishedAnimation.cancel();
                  }
                );
                if (!animation) setAssignedPanelWidth(item, item.panelWidth, false);
              });
            });
          } else if (animatePanelWidth) {
            animateAssignedPanelWidth(
              panel,
              previousPanelWidth,
              item.panelWidth,
              finishedAnimation => finishedAnimation.cancel()
            );
          }
        } else {
          for (const browser of assignedPanelBrowsers.values()) browser.hidden = true;
          this.browser.hidden = false;
        }
        if (!item && animatePanelWidth && panel) {
          animateAssignedPanelWidth(
            panel,
            previousPanelWidth,
            panel.getBoundingClientRect().width,
            finishedAnimation => finishedAnimation.cancel()
          );
        }
        return result;
      };

      const originalHidePanel = controller.hide.bind(controller);
      controller.hide = function (...args) {
        if (!activeAssignedItemId) return originalHidePanel(...args);

        cancelPendingAssignedClose();
        const panel = document.getElementById("sidebar-box");
        if (activeAssignedDisplayMode === "overlay") {
          assignedCloseAnimation = animateAssignedOverlayPanel(panel, true);
        } else if (panel) {
          const currentWidth = panel.getBoundingClientRect().width;
          panel.style.setProperty("min-width", "0px");
          assignedCloseAnimation = animateAssignedPanelWidth(
            panel,
            currentWidth,
            0
          );
        }

        const finishClose = () => {
          assignedCloseTimer = null;
          const finishedAnimation = assignedCloseAnimation;
          assignedCloseAnimation = null;
          const result = originalHidePanel(...args);
          exitAssignedOverlayMode();
          cleanupAssignedResize();
          activeAssignedItemId = null;
          activeAssignedDisplayMode = "native";
          setAssignedPanelHeaderCompact(false);
          finishedAnimation?.cancel();
          return result;
        };

        if (assignedCloseAnimation) {
          assignedCloseAnimation.onfinish = finishClose;
        } else {
          assignedCloseTimer = window.setTimeout(finishClose, getAssignedAnimationDuration());
        }
      };
    }
    const activeItem = assignedItems.find(item => item.id === controller.currentID);
    activeAssignedItemId = activeItem?.id || null;
    activeAssignedDisplayMode = activeItem?.panelMode === "overlay" ? "overlay" : "native";
    setAssignedPanelHeaderCompact(!!activeItem);
    if (activeItem) {
      setupAssignedResize(activeItem);
      showAssignedPanel(activeItem, controller);
      if (activeAssignedDisplayMode === "overlay") enterAssignedOverlayMode();
    }
    if (!controller.__siteBarPositionObserverInstalled) {
      controller.__siteBarPositionObserverInstalled = true;
      const positionObserver = {
        observe() {
          const currentController = window.SidebarController;
          const currentItem = assignedItems.find(
            item => item.id === currentController?.currentID
          );
          setAssignedPanelHeaderCompact(
            !!currentItem
          );
          if (currentItem) updateAssignedResizeGrip(currentItem);
          if (activeAssignedDisplayMode === "overlay") {
            exitAssignedOverlayMode();
            window.setTimeout(() => {
              if (
                activeAssignedDisplayMode === "overlay" &&
                activeAssignedItemId === currentController?.currentID
              ) {
                enterAssignedOverlayMode();
              }
            }, 0);
          }
        },
      };
      Services.prefs.addObserver("sidebar.position_start", positionObserver);
      window.addEventListener("unload", () => {
        Services.prefs.removeObserver("sidebar.position_start", positionObserver);
      }, { once: true });
    }
    const originalShowView = launcher.showView.bind(launcher);
    launcher.showView = async (view, triggerNode) => {
      if (view === addAssignedTool.id) {
        promptAssignedItem();
        return;
      }
      const assignedItem = assignedItems.find(item => item.id === view);
      if (assignedItem) clearAssignedNotification(assignedItem.id);
      return originalShowView(view, triggerNode);
    };
    installAssignedContextMenu(launcher);
  }

  function getLauncher() {
    return document.getElementById("sidebar-main")?.firstElementChild?.localName === "sidebar-main"
      ? document.getElementById("sidebar-main").firstElementChild
      : document.querySelector("sidebar-main");
  }

  function applyVerticalLayout(launcher) {
    const root = launcher?.shadowRoot;
    if (!root) return;
    const buttons = [...root.querySelectorAll("moz-button, button")];
    if (!buttons.length) return;

    for (const button of root.querySelectorAll(
      ".tools-and-extensions.actions-list:not(.overflow-button) > moz-button[view]"
    )) {
      button.setAttribute("draggable", "true");
    }
    installIconDragging(root);

    let rail = buttons[0].parentElement;
    while (rail && !buttons.every(button => rail.contains(button))) rail = rail.parentElement;
    const groups = rail ? [rail] : [...new Set(buttons.map(button => button.parentElement).filter(Boolean))];
    for (const group of groups) {
      group.style.setProperty("display", "flex", "important");
      group.style.setProperty("flex-direction", "column", "important");
      group.style.setProperty("align-items", "stretch", "important");
      group.style.setProperty("justify-content", "flex-start", "important");
      group.style.setProperty("width", "100%", "important");
    }
    for (const button of buttons) {
      button.style.setProperty("align-self", "stretch", "important");
      button.style.setProperty("flex", "0 0 auto", "important");
    }
  }

  function handleSidebarItemsChanged() {
    const controller = window.SidebarController;
    if (!controller) return;
    applySavedIconOrder(controller);
    applyVerticalLayout(getLauncher());
    updateAssignedNotificationBadges();
  }

  function initialize(attempt = 0) {
    const controller = window.SidebarController;
    const launcher = getLauncher();
    if (!controller || !launcher?.shadowRoot) {
      if (attempt < 40) window.setTimeout(() => initialize(attempt + 1), 250);
      return;
    }

    // Keep SiteBar entries registered with Firefox's tool preference so their
    // hidden state remains independent when other icons are changed.
    const toolsPref = "sidebar.main.tools";
    const toolsRegisteredPref = "sitebar.v2.toolsRegistered";
    let enabledTools = Services.prefs.getStringPref(toolsPref, "")
      .split(",")
      .filter(Boolean);
    if (!Services.prefs.getBoolPref(toolsRegisteredPref, false)) {
      for (const item of assignedItems) {
        if (!enabledTools.includes(item.name)) enabledTools.push(item.name);
      }
      if (!enabledTools.includes(addAssignedTool.name)) enabledTools.push(addAssignedTool.name);
      Services.prefs.setStringPref(toolsPref, enabledTools.join(","));
      Services.prefs.setBoolPref(toolsRegisteredPref, true);
    } else if (!enabledTools.includes(addAssignedTool.name)) {
      enabledTools.push(addAssignedTool.name);
      Services.prefs.setStringPref(toolsPref, enabledTools.join(","));
    }
    enabledTools = new Set(
      Services.prefs.getStringPref(toolsPref, "").split(",").filter(Boolean)
    );

    const observer = new MutationObserver(() => applyVerticalLayout(launcher));
    observer.observe(launcher.shadowRoot, { childList: true, subtree: true });
    applyVerticalLayout(launcher);

    for (const item of assignedItems) syncAssignedItem(item, controller, enabledTools);
    syncAddAssignedTool(controller, enabledTools);
    applySavedIconOrder(controller);
    for (const eventName of ["SidebarItemAdded", "SidebarItemChanged", "SidebarItemRemoved"]) {
      window.addEventListener(eventName, handleSidebarItemsChanged);
    }
    window.dispatchEvent(new CustomEvent("SidebarItemAdded"));
    installAssignedToolbarActions(launcher);
    applyVerticalLayout(launcher);
    refreshSidebarCustomization();
  }

  initialize();
})();
