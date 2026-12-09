# Development structure

## Source layout

- `src/chrome/sitebar.uc.js` is the Firefox AutoConfig entry point. Keep this path stable because the loader and installer depend on it.
- `src/chrome/modules/` contains the SiteBar runtime modules. `core.js` owns shared state and startup; `cards.js` owns card panels and toolbar actions; `card-editor.js` owns the add and edit card dialog; `notifications.js` owns website notification badges; `toolbar.js` owns icon order and vertical layout.
- `src/chrome/icons/` contains SVG assets, and `src/chrome/locales/` contains the localization catalog.
- `installer/firefox/` contains the Firefox AutoConfig files. The PowerShell scripts in `installer/` install and remove SiteBar files in Firefox profiles.
- `setup/` contains the Windows Setup application source. `tools/` contains the build scripts.
- `docs/` contains lowercase, kebab-case documentation filenames. `README.md` and `CHANGELOG.md` keep their conventional root names.

The entry point loads the locale catalog and `modules/core.js`. Core then loads `toolbar.js`, `cards.js`, `notifications.js`, and `card-editor.js` in dependency order before initializing the UI. When adding a runtime module, place it in `src/chrome/modules/` and add it to the loader in `core.js`. The installer copies all JavaScript files from that directory into each selected profile.

## Naming

- Use lowercase directory names.
- Use lowercase kebab-case for JavaScript modules, SVG assets, and documentation files.
- Keep `sitebar.uc.js` as the fixed Firefox entry-point name.
- Keep PowerShell build and installer scripts in their existing Verb-Noun PascalCase form; their paths are part of the project workflow.
- Name C# source files after their main type in PascalCase.
- Keep Firefox-visible strings in `src/chrome/locales/sitebar-locales.js`.

## Local files

`runtime/` contains a local Firefox installation and profile. `dist/` and the generated Setup executable are local build outputs. They are not source files; preserve existing local contents and do not commit them.
