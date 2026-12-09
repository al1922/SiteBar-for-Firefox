# Installing SiteBar in regular Firefox (Windows)

This setup uses the regular Firefox application but creates a separate profile for SiteBar. It does not import bookmarks, cookies, history, or saved passwords from your default profile.

## Requirements

- Firefox Desktop for Windows.
- Administrator approval for the AutoConfig files installed in Firefox's program directory.
- All Firefox windows closed during installation and uninstallation.
- No compiler or PowerShell commands are needed when using a prepared release ZIP.

## What the installer changes

Firefox AutoConfig is configured through **defaults\pref\autoconfig.js** and a **.cfg** file in the program directory. Mozilla documents this setup in the [AutoConfig guide](https://support.mozilla.org/en-US/kb/customizing-firefox-using-autoconfig). The autoconfig.js file in this project uses LF line endings, as required by Firefox.

The installer copies two AutoConfig files into the selected Firefox installation directory. It disables the AutoConfig sandbox so the loader can load the Firefox UI script from the profile. AutoConfig applies at the installation level, so this setting affects launches of every profile using that installation. The loader starts SiteBar only in a profile containing **chrome\sitebar.uc.js**.

Both launchers request the English (en-US) Firefox interface in the dedicated SiteBar profile. They keep this preference in a marked section of that profile's **user.js**; your regular Firefox profile is not changed. The English locale must be available in the selected Firefox installation. Firefox's language settings and installed language packs determine which interface locales are available; see Mozilla's [language guide](https://support.mozilla.org/en-US/kb/use-firefox-another-language).

SiteBar reads Firefox's resolved application locale and uses the matching strings from the bundled localization catalog. The catalog currently contains 46 locale entries covering 44 languages; unsupported locales fall back to English after exact-locale and base-language matching. When Firefox changes its interface language, restart the SiteBar Firefox instance to load the corresponding SiteBar language.

By default, SiteBar uses a new profile at **%LOCALAPPDATA%\SiteBar\FirefoxProfile**. Its data remains separate from your regular profile. Firefox supports launching a specific profile with the **-profile** option; see Mozilla's [Firefox command-line documentation](https://firefox-source-docs.mozilla.org/browser/CommandLineParameters.html).

Do not continue if you do not accept running AutoConfig with its sandbox disabled. The installer stops if it finds an existing **autoconfig.js** or **mozilla.cfg** in the program directory; it will not merge or overwrite an existing configuration.

## Installation steps

1. Download the [latest Windows installer package (ZIP)](https://github.com/al1922/SiteBar-for-Firefox/releases/latest/download/SiteBar-for-Firefox-Windows.zip) and extract it to a folder. You do not need the repository's source-code archive.
2. Close all Firefox windows.
3. Double-click **SiteBarSetup.exe**. Select the Firefox installation if more than one is listed.
4. Read the AutoConfig notice, acknowledge it, and select **Install**.
5. Approve the Windows administrator prompt. Setup creates the separate SiteBar profile and adds shortcuts to the desktop and Start menu.
6. Open **SiteBar for Firefox** from the desktop shortcut.

Setup does not request administrator privileges until you click **Install**. It chooses **%LOCALAPPDATA%\SiteBar\FirefoxProfile** for the separate profile. The profile path is displayed before you continue.

No PowerShell window, typed confirmation, or developer tools are part of the normal installation. Setup uses the bundled installer scripts internally and records details in **%LOCALAPPDATA%\SiteBar\setup.log** if an error occurs.

You can view the profile in **about:profiles**. Do not open the same profile simultaneously in another Firefox process.

## Updating

To update from a newer release, extract the new release ZIP and run **SiteBarSetup.exe**. In the manager screen, select **Update files**. Close and reopen SiteBar Firefox to load the updated files. This copies the release files into **%LOCALAPPDATA%\SiteBar\App**; it does not change AutoConfig or the Firefox profile.

When developing from source, rebuild the launchers and Setup with **tools\Build-Launchers.ps1**. The release packaging script is **tools\Build-ReleasePackage.ps1**.

A Firefox update may change or remove AutoConfig files in the program directory. Do not overwrite files that do not belong to SiteBar. If the configuration stops working, close Firefox and first run the uninstaller below. It removes files that still match the installation manifest and leaves modified files for manual review. The manifest is stored at **%LOCALAPPDATA%\SiteBar\install-manifest.json**.

## Uninstalling

1. Close all Firefox windows.
2. Open **SiteBar Setup** from the Start menu.
3. Select **Uninstall** and approve the Windows administrator prompt.

The uninstaller removes AutoConfig files only when their contents match the hashes recorded during installation. It preserves modified files for manual review. It keeps the dedicated Firefox profile and its data, including history, cookies, and saved logins.
