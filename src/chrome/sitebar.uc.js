(function siteBarEntry() {
  if (window.__siteBarInstalled) return;
  window.__siteBarInstalled = true;

  const scriptLoader = Components.classes["@mozilla.org/moz/jssubscript-loader;1"]
    .getService(Components.interfaces.mozIJSSubScriptLoader);
  try {
    scriptLoader.loadSubScript("resource://sitebar/locales/sitebar-locales.js", window, "UTF-8");
  } catch (error) {
    console.error("SiteBar: localization resource could not be loaded", error);
  }

  try {
    scriptLoader.loadSubScript("resource://sitebar/modules/core.js", window, "UTF-8");
  } catch (error) {
    console.error("SiteBar: core module could not be loaded", error);
  }
})();
