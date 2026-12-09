# Installing SiteBar in regular Firefox (Windows)

This setup uses your regular Firefox application and installs SiteBar into an existing Firefox profile you select. Its bookmarks, cookies, history, saved passwords, and language remain in that profile.

## Requirements

- Firefox Desktop for Windows.
- Administrator approval for the AutoConfig files installed in Firefox's program directory.
- All Firefox windows closed during installation and uninstallation.
- No compiler or PowerShell commands are needed when using a prepared release ZIP.

## What the installer changes

Firefox AutoConfig is configured through **defaults\pref\autoconfig.js** and a **.cfg** file in the program directory. Mozilla documents this setup in the [AutoConfig guide](https://support.mozilla.org/en-US/kb/customizing-firefox-using-autoconfig). The autoconfig.js file in this project uses LF line endings, as required by Firefox.

The installer copies two AutoConfig files into the selected Firefox installation directory. It disables the AutoConfig sandbox so the loader can load the Firefox UI script from the profile. AutoConfig applies at the installation level, so this setting affects launches of every profile using that installation. The loader starts SiteBar only in a profile containing **chrome\sitebar.uc.js**.

SiteBar does not change a profile's Firefox language. It reads Firefox's resolved application locale and uses the matching strings from the bundled localization catalog. It currently includes 46 locale entries covering 44 languages, with English as the fallback. Firefox's language settings and installed language packs determine which interface locales are available; see Mozilla's [language guide](https://support.mozilla.org/en-US/kb/use-firefox-another-language). Restart Firefox after changing its interface language to load the corresponding SiteBar language.

Setup selects **All profiles** by default. This includes profiles registered in the current Windows account when Setup runs. You can choose a single profile instead, or browse to another existing profile folder. Setup does not create profiles. SiteBar loads automatically whenever Firefox opens a profile where it is installed, regardless of the Firefox shortcut or launch method. Profiles created later need to be installed separately.

Do not continue if you do not accept running AutoConfig with its sandbox disabled. The installer stops if it finds an existing **autoconfig.js** or **mozilla.cfg** in the program directory; it will not merge or overwrite an existing configuration.

## Installation steps

1. Download the [latest Windows installer package (ZIP)](https://github.com/al1922/SiteBar-for-Firefox/releases/latest/download/SiteBar-for-Firefox-Windows.zip) and extract it to a folder. You do not need the repository's source-code archive.
2. Close all Firefox windows.
3. Double-click **SiteBarSetup.exe**. Select the Firefox installation. **All profiles** is selected by default; choose one existing profile to limit the installation.
4. Read the setup notice, accept the change, and select **Install**.
5. Approve the Windows administrator prompt. Setup adds SiteBar to the selected profile or profiles.

Setup does not request administrator privileges until you click **Install**. It does not create profiles or alter their Firefox language. **All profiles** means profiles registered for the current Windows account.

No PowerShell window, typed confirmation, or developer tools are part of the normal installation. Setup uses the bundled installer scripts internally and records details in **%LOCALAPPDATA%\SiteBar\setup.log** if an error occurs.

You can view the profile in **about:profiles**. Do not open the same profile simultaneously in another Firefox process.

## Updating

### Upgrading from v0.2.1 or earlier

Version 0.2.2 stores the Firefox UI in modules under each profile's **chrome\modules** directory. Existing installations need a one-time reinstall so those files are copied into the profiles:

1. Before using **Update files** or replacing the current app files, open the currently installed SiteBar Setup and select **Uninstall**.
2. Extract the v0.2.2 release ZIP and run its **SiteBarSetup.exe**. Install it into the same Firefox profile or profiles.

The uninstaller removes SiteBar files only when they still match the old installation; modified files are kept for review. Firefox profiles and their data, including saved SiteBar card settings, remain in place.

### Later updates

To update from a newer release, extract the new release ZIP and run **SiteBarSetup.exe**. In the manager screen, select **Update files**. Restart Firefox to load the updated files. This copies the release files into **%LOCALAPPDATA%\SiteBar\App**; it does not change AutoConfig or the Firefox profiles.

When developing from source, build Setup with **tools\Build-Setup.ps1**. The release packaging script is **tools\Build-ReleasePackage.ps1**.

A Firefox update may change or remove AutoConfig files in the program directory. Do not overwrite files that do not belong to SiteBar. If the configuration stops working, close Firefox and first run the uninstaller below. It removes files that still match the installation manifest and leaves modified files for manual review. The manifest is stored at **%LOCALAPPDATA%\SiteBar\install-manifest.json**.

## Uninstalling

1. Close all Firefox windows.
2. Open **SiteBar Setup** from the Start menu.
3. Select **Uninstall** and approve the Windows administrator prompt.

The uninstaller removes AutoConfig files only when their contents match the hashes recorded during installation. It preserves modified files for manual review. It keeps all selected Firefox profiles and their data, including history, cookies, and saved logins. The Firefox desktop shortcut remains available and opens the installed Firefox application.
