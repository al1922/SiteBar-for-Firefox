# Preparing the project for GitHub

The repository contains source code and scripts. Local executable files, the Firefox copy, and personal profile data are excluded by .gitignore.

## Create an empty GitHub repository

1. Sign in to GitHub and create an empty repository, for example **sitebar-for-firefox**.
2. Do not select the options to add a README, .gitignore, or license; these files already exist locally.

## Create the initial commit and push

If this folder is not already a Git repository, initialize it first:

```powershell
git init -b main
```

In PowerShell, from the project folder, prepare and review the files:

```powershell
git status --short
git add .
git status --short
```

Before committing, confirm that the status does not list the local Firefox copy, profile data, cookies, saved logins, or EXE files. Git ignores those local files through .gitignore.

If Git has no author identity configured, set it for this repository using your own details:

```powershell
git config user.name "Your Name"
git config user.email "your-github-address@example.com"
```

Then create the first commit and connect the remote repository:

```powershell
git commit -m "Prepare SiteBar for Firefox"
git remote add origin https://github.com/YOUR_USERNAME/sitebar-for-firefox.git
git push -u origin main
```

GitHub will ask you to authenticate using your configured credential manager. You can use the SSH URL from GitHub instead of HTTPS. This project has not been connected to a remote repository or published.

## Windows release package

Build the launchers and graphical installer, then prepare a user-ready ZIP:

```powershell
.\tools\Build-ReleasePackage.ps1
```

The package is written to **dist\SiteBar-for-Firefox-Windows.zip**. Attach that ZIP to a GitHub Release. The package includes **SiteBarSetup.exe** and the files it needs. Users should download the ZIP from **Releases**, extract it, and double-click Setup. GitHub's automatic source-code ZIPs do not contain the compiled Setup executable.

The EXE files and **dist** output are ignored by Git; do not add generated executables to the source commit.

## License

The project does not have a license file yet. Decide how others may use, modify, or distribute the code before inviting public reuse.
