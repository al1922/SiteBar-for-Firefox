# Changelog

## v0.2.2 - 2026-12-09

- Split the Firefox UI runtime into focused modules while keeping its AutoConfig entry point stable.
- Updated installation, uninstallation, and Setup bundle checks to include the runtime modules.
- Added a one-time uninstall/reinstall migration for existing profiles; Firefox profile data and saved SiteBar settings remain in place.
- Standardized documentation filenames and added a guide to the project structure and naming conventions.

## v0.2.1 - 2026-12-09

- Fixed the Setup Cancel button and Windows PowerShell script encoding.
- Changed installer and uninstaller messages to English.
- Added repair of stale Firefox shortcuts and desktop launchers that point to the removed prototype runtime.
- Restored or repaired the Firefox desktop shortcut after SiteBar is uninstalled.
- Made installation into all detected Firefox profiles the default.
- Simplified the Windows Setup window to a compact layout with a short summary and a clear Firefox-close reminder.

## v0.2.0 - 2026-12-09

- Added installation into one or all existing Firefox profiles registered in the current Windows account.
- Removed the separate SiteBar browser launcher. SiteBar now loads through any normal Firefox launch in profiles where it is installed.
- Preserved each selected profile's existing Firefox language and data. Setup no longer creates a separate profile.

## v0.1.0 - 2026-12-09

- Added a graphical Windows Setup app for installing, updating, and uninstalling SiteBar without user-run PowerShell commands.
- Added a local release packaging script that creates a ready-to-extract Windows ZIP for GitHub Releases.
- Organized the Setup app, installer, source files, and documentation.
- Added regular-Firefox installation using a separate SiteBar profile.
- Added an uninstaller that checks file hashes before removing AutoConfig.
- Renamed assigned-site labels in the Firefox UI to website cards.
- Enabled website notifications by default and moved the option into the Settings section.
- Added locale-aware UI text based on Firefox's active application language, with catalogs for 44 languages and an English fallback for other locales.
- Configured the former launchers to request the English (en-US) interface in the dedicated SiteBar profile.
- Excluded local Firefox copies, profile data, generated executables, and user data from Git.
