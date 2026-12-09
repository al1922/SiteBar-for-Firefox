(function siteBarCards(window) {
  const runtime = window.__siteBarRuntime;
  const core = runtime.core;
  const {
    assignedItems,
    defaultPanelWidthPref,
    assignedIconUrl,
    saveAssignedItems,
    assignedPanelUrl,
    assignedTitleFallback,
    setToolNameEnabled,
    addAssignedTool,
    refreshSidebarCustomization,
    t,
  } = core;

  const assignedPanelBrowsers = new Map();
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
    runtime.toolbar.saveIconOrder(
      runtime.toolbar.readIconOrder().filter(id => id !== item.id)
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
      if (id) runtime.cardEditor.promptAssignedItem(id);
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
    runtime.notifications.installAssignedNotificationBadgeStyle(launcher);
    if (runtime.notifications.areSiteNotificationsEnabled()) {
      runtime.notifications.setSiteNotificationsEnabled(true);
    }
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
        runtime.cardEditor.promptAssignedItem();
        return;
      }
      const assignedItem = assignedItems.find(item => item.id === view);
      if (assignedItem) runtime.notifications.clearAssignedNotification(assignedItem.id);
      return originalShowView(view, triggerNode);
    };
    installAssignedContextMenu(launcher);
  }

  runtime.cards = Object.freeze({
    syncAssignedItem,
    syncAddAssignedTool,
    removeAssignedItem,
    installAssignedToolbarActions,
  });
})(window);
