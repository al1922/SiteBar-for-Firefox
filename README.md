# SiteBar for Firefox

**Keep the sites you use close at hand.**

SiteBar adds a vertical icon bar to Firefox. Open your favorite websites in a sidebar card while keeping your browser tabs at the top.

<p align="center">
  <img src="docs/images/sitebar-native-mode.png" alt="A website card open beside the active Firefox page" width="100%">
</p>

## Choose how a card opens

<table>
  <tr>
    <td width="50%"><img src="docs/images/sitebar-resize-card.png" alt="Native mode: a card sits beside the active page and can be resized" width="100%"></td>
    <td width="50%"><img src="docs/images/sitebar-overlay-mode.png" alt="Overlay mode: a card opens over the page" width="100%"></td>
  </tr>
  <tr>
    <td><strong>Native mode</strong><br>Keep the card beside the page and adjust its width.</td>
    <td><strong>Overlay mode</strong><br>Open the card over the page without giving up page width.</td>
  </tr>
</table>

## Add your own sites

Add a website using its address. SiteBar can use the site's own name and icon automatically.

<p align="center">
  <img src="docs/images/sitebar-add-card.png" alt="Adding a website card by entering its address" width="78%">
</p>

## Make the sidebar yours

Show the tools and cards you want, arrange them to suit your habits, and enable website notification dots from the sidebar settings. A dot reflects a notification sent by a site to Firefox; it does not count unread messages.

<p align="center">
  <img src="docs/images/sitebar-customize.png" alt="Sidebar settings, visible cards, and website notifications" width="78%">
</p>

## Get started

### Install in your existing Firefox

SiteBar uses your installed Firefox with a dedicated profile. Your regular Firefox profile, bookmarks, cookies, history, and saved logins remain separate.

1. Download the [latest Windows installer package (ZIP)](https://github.com/al1922/SiteBar-for-Firefox/releases/latest/download/SiteBar-for-Firefox-Windows.zip) and extract it. You do not need to clone the repository or download its source-code archive.
2. Close all Firefox windows.
3. Double-click **SiteBarSetup.exe**.
4. Choose the Firefox installation, review the AutoConfig change shown in Setup, tick the acknowledgement, and click **Install**.
5. Approve the Windows administrator prompt. Setup creates the separate SiteBar profile and adds a desktop shortcut.

Open **SiteBar for Firefox** from the desktop to start it. Use **SiteBar Setup** in the Start menu later to update the app files or uninstall SiteBar. Uninstall keeps the dedicated profile and its data.

No PowerShell commands or development tools are needed to install a prepared release. The Setup app handles the installation and Windows displays an administrator prompt for the Firefox configuration change. Read the [installation guide](docs/INSTALLATION-FIREFOX.md) for what changes and troubleshooting.

To prepare a local release package from source, run `tools\Build-ReleasePackage.ps1`. It creates **dist\SiteBar-for-Firefox-Windows.zip**. A GitHub source-code ZIP does not include the compiled Setup app; release users should download the prepared ZIP from **Releases**.
