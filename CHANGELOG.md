# Changelog

## v0.1.0 - 2026-12-09

- Added a graphical Windows Setup app for installing, updating, launching, and uninstalling SiteBar without user-run PowerShell commands.
- Added a local release packaging script that creates a ready-to-extract Windows ZIP for GitHub Releases.
- Organized source files, launchers, installer, and documentation.
- Added regular-Firefox installation using a separate SiteBar profile.
- Added an uninstaller that checks file hashes before removing AutoConfig.
- Renamed assigned-site labels in the Firefox UI to website cards.
- Enabled website notifications by default and moved the option into the Settings section.
- Added locale-aware UI text based on Firefox's active application language, with catalogs for 44 languages and an English fallback for other locales.
- Configured both launchers to request the English (en-US) interface in the dedicated SiteBar profile.
- Excluded the local Firefox copy, profile, launcher executables, and user data from Git.
