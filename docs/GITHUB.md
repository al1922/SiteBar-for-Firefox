# Publishing a Windows release

The repository is already hosted on GitHub. The compiled Setup app is not committed to the source repository; users download it in the prepared release ZIP.

Build the package on Windows:

```powershell
.\tools\Build-ReleasePackage.ps1
```

This compiles **SiteBarSetup.exe** and creates **dist\SiteBar-for-Firefox-Windows.zip**. Push the release commit and its version tag to GitHub, then create a GitHub Release from that tag and attach the ZIP. GitHub's automatic source-code archives do not include the compiled Setup app.

The release ZIP contains the Setup app and its required files. Users extract the ZIP and run **SiteBarSetup.exe**; they do not need PowerShell or development tools.
