(function siteBarToolbar(window) {
  const iconOrderPref = "sitebar.v2.iconOrder";
  const dragRoots = new WeakSet();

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

  function saveIconOrder(order) {
    Services.prefs.setStringPref(iconOrderPref, JSON.stringify(order));
  }

  const runtime = window.__siteBarRuntime;
  runtime.toolbar = Object.freeze({
    readIconOrder,
    saveIconOrder,
    applySavedIconOrder,
    applyVerticalLayout,
  });
})(window);
