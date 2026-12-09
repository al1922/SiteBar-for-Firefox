(function siteBarNotifications(window) {
  const runtime = window.__siteBarRuntime;
  const core = runtime.core;
  const {
    assignedItems,
    siteNotificationsEnabledPref,
    assignedIconUrl,
    saveAssignedItems,
    assignedPanelUrl,
  } = core;
  const { syncAssignedItem } = runtime.cards;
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

  runtime.notifications = Object.freeze({
    areSiteNotificationsEnabled,
    assignedItemOrigin,
    updateAssignedNotificationBadges,
    installAssignedNotificationBadgeStyle,
    clearAssignedNotification,
    setSiteNotificationsEnabled,
  });
})(window);
