(function siteBarCore() {
  const t = (key, args) => window.SiteBarL10n?.get(key, args) || key;
  const siteBarRuntime = window.__siteBarRuntime || (window.__siteBarRuntime = Object.create(null));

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
        siteBarRuntime.notifications.setSiteNotificationsEnabled(notificationsCheckbox.checked);
      });
      settingsSection.appendChild(notificationsCheckbox);
    }
    notificationsCheckbox.checked = siteBarRuntime.notifications.areSiteNotificationsEnabled();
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

  function getLauncher() {
    return document.getElementById("sidebar-main")?.firstElementChild?.localName === "sidebar-main"
      ? document.getElementById("sidebar-main").firstElementChild
      : document.querySelector("sidebar-main");
  }

  function handleSidebarItemsChanged() {
    const controller = window.SidebarController;
    if (!controller) return;
    siteBarRuntime.toolbar.applySavedIconOrder(controller);
    siteBarRuntime.toolbar.applyVerticalLayout(getLauncher());
    siteBarRuntime.notifications.updateAssignedNotificationBadges();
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

    const observer = new MutationObserver(() => siteBarRuntime.toolbar.applyVerticalLayout(launcher));
    observer.observe(launcher.shadowRoot, { childList: true, subtree: true });
    siteBarRuntime.toolbar.applyVerticalLayout(launcher);

    for (const item of assignedItems) siteBarRuntime.cards.syncAssignedItem(item, controller, enabledTools);
    siteBarRuntime.cards.syncAddAssignedTool(controller, enabledTools);
    siteBarRuntime.toolbar.applySavedIconOrder(controller);
    for (const eventName of ["SidebarItemAdded", "SidebarItemChanged", "SidebarItemRemoved"]) {
      window.addEventListener(eventName, handleSidebarItemsChanged);
    }
    window.dispatchEvent(new CustomEvent("SidebarItemAdded"));
    siteBarRuntime.cards.installAssignedToolbarActions(launcher);
    siteBarRuntime.toolbar.applyVerticalLayout(launcher);
    refreshSidebarCustomization();
  }

  siteBarRuntime.core = {
    get assignedItems() { return assignedItems; },
    assignedItemsPref,
    defaultPanelWidthPref,
    siteNotificationsEnabledPref,
    assignedIconLibrary,
    assignedIconLibraryIds,
    normalizeAssignedIcon,
    assignedIconUrl,
    saveAssignedItems,
    assignedPanelUrl,
    assignedTitleFallback,
    setToolNameEnabled,
    addAssignedTool,
    refreshSidebarCustomization,
    t,
  };
  const moduleLoader = Components.classes["@mozilla.org/moz/jssubscript-loader;1"]
    .getService(Components.interfaces.mozIJSSubScriptLoader);
  moduleLoader.loadSubScript("resource://sitebar/modules/toolbar.js", window, "UTF-8");
  moduleLoader.loadSubScript("resource://sitebar/modules/cards.js", window, "UTF-8");
  moduleLoader.loadSubScript("resource://sitebar/modules/notifications.js", window, "UTF-8");
  moduleLoader.loadSubScript("resource://sitebar/modules/card-editor.js", window, "UTF-8");

  initialize();
})();
