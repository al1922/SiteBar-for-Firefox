(function siteBarCardEditor(window) {
  const runtime = window.__siteBarRuntime;
  const core = runtime.core;
  const {
    t,
    assignedItems,
    assignedIconLibrary,
    assignedIconLibraryIds,
    normalizeAssignedIcon,
    saveAssignedItems,
    assignedPanelUrl,
    assignedTitleFallback,
    setToolNameEnabled,
    addAssignedTool,
    refreshSidebarCustomization,
  } = core;
  const { assignedItemOrigin } = runtime.notifications;
  const { syncAssignedItem } = runtime.cards;
  const { readIconOrder, saveIconOrder, applySavedIconOrder } = runtime.toolbar;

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
        saveIconOrder(order);
        applySavedIconOrder(controller);
        window.dispatchEvent(new CustomEvent("SidebarItemAdded"));
      }
      close();
      refreshSidebarCustomization();
    });
    window.setTimeout(() => urlInput.focus(), 0);
  }

  runtime.cardEditor = Object.freeze({ promptAssignedItem });
})(window);
