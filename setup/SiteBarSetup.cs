using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal static class SiteBarSetup
{
    private static readonly string LocalDataRoot = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "SiteBar");
    private static readonly string ApplicationRoot = Path.Combine(LocalDataRoot, "App");
    private static readonly string ManifestPath = Path.Combine(LocalDataRoot, "install-manifest.json");

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--worker-install")
        {
            return RunInstaller(true, args.Length > 1 ? args[1] : "", args.Length > 2 ? args[2] : "", false);
        }
        if (args.Length > 0 && args[0] == "--worker-install-all")
        {
            return RunInstaller(true, args.Length > 1 ? args[1] : "", "", true);
        }
        if (args.Length > 0 && args[0] == "--worker-uninstall")
        {
            return RunInstaller(false, "", "", false);
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm());
        return 0;
    }

    private static int RunInstaller(bool install, string firefoxPath, string profilePath, bool allProfiles)
    {
        string scriptPath = Path.Combine(
            ApplicationRoot,
            "installer",
            install ? "Install-SiteBar.ps1" : "Uninstall-SiteBar.ps1");
        string logPath = Path.Combine(LocalDataRoot, "setup.log");
        string powershellPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.System),
            "WindowsPowerShell",
            "v1.0",
            "powershell.exe");

        if (!File.Exists(scriptPath) || !File.Exists(powershellPath))
        {
            WriteSetupLog(logPath, "The installer script or Windows PowerShell could not be found.");
            return 2;
        }

        var arguments = new StringBuilder();
        arguments.Append("-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ");
        arguments.Append(QuoteArgument(scriptPath));
        arguments.Append(" -ApprovedFromGui");
        if (install)
        {
            arguments.Append(" -FirefoxPath ");
            arguments.Append(QuoteArgument(firefoxPath));
            if (allProfiles)
            {
                arguments.Append(" -AllProfiles");
            }
            else
            {
                arguments.Append(" -ProfilePath ");
                arguments.Append(QuoteArgument(profilePath));
            }
        }

        var output = new StringBuilder();
        object outputLock = new object();
        try
        {
            var start = new ProcessStartInfo
            {
                FileName = powershellPath,
                Arguments = arguments.ToString(),
                WorkingDirectory = ApplicationRoot,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };

            using (var process = new Process())
            {
                process.StartInfo = start;
                process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
                {
                    if (eventArgs.Data != null)
                    {
                        lock (outputLock) output.AppendLine(eventArgs.Data);
                    }
                };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
                {
                    if (eventArgs.Data != null)
                    {
                        lock (outputLock) output.AppendLine(eventArgs.Data);
                    }
                };

                process.Start();
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                process.WaitForExit();
                process.WaitForExit();
                WriteSetupLog(logPath, output.ToString());
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            WriteSetupLog(logPath, error.ToString());
            return 3;
        }
    }

    private static string QuoteArgument(string value)
    {
        return "\"" + (value ?? "").Replace("\"", "\\\"") + "\"";
    }

    private static void WriteSetupLog(string path, string contents)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, contents ?? "", new UTF8Encoding(false));
        }
        catch
        {
        }
    }

    private static bool IsSamePath(string first, string second)
    {
        return String.Equals(
            Path.GetFullPath(first).TrimEnd(Path.DirectorySeparatorChar),
            Path.GetFullPath(second).TrimEnd(Path.DirectorySeparatorChar),
            StringComparison.OrdinalIgnoreCase);
    }

    private static void CopyDirectory(string source, string destination)
    {
        if (!Directory.Exists(source))
        {
            throw new DirectoryNotFoundException("Required package folder is missing: " + source);
        }

        Directory.CreateDirectory(destination);
        foreach (string sourceFile in Directory.GetFiles(source))
        {
            string destinationFile = Path.Combine(destination, Path.GetFileName(sourceFile));
            if (!IsSamePath(sourceFile, destinationFile))
            {
                File.Copy(sourceFile, destinationFile, true);
            }
        }
        foreach (string sourceDirectory in Directory.GetDirectories(source))
        {
            CopyDirectory(sourceDirectory, Path.Combine(destination, Path.GetFileName(sourceDirectory)));
        }
    }

    private static void CopyPackage(string sourceRoot)
    {
        Directory.CreateDirectory(ApplicationRoot);
        CopyDirectory(Path.Combine(sourceRoot, "src"), Path.Combine(ApplicationRoot, "src"));
        CopyDirectory(Path.Combine(sourceRoot, "installer"), Path.Combine(ApplicationRoot, "installer"));

        string obsoleteLauncherDirectory = Path.Combine(ApplicationRoot, "launcher");
        foreach (string obsoleteLauncherFile in new[] {
            "SiteBarFirefoxLauncher.exe",
            "SiteBarFirefoxLauncher.cs",
            "SiteBarSetup.cs"
        })
        {
            string obsoletePath = Path.Combine(obsoleteLauncherDirectory, obsoleteLauncherFile);
            if (File.Exists(obsoletePath)) File.Delete(obsoletePath);
        }
        if (Directory.Exists(obsoleteLauncherDirectory) && Directory.GetFileSystemEntries(obsoleteLauncherDirectory).Length == 0)
        {
            Directory.Delete(obsoleteLauncherDirectory);
        }

        string sourceSetup = Path.Combine(sourceRoot, "SiteBarSetup.exe");
        string destinationSetup = Path.Combine(ApplicationRoot, "SiteBarSetup.exe");
        if (!File.Exists(sourceSetup))
        {
            throw new FileNotFoundException("SiteBarSetup.exe is missing from the package.", sourceSetup);
        }
        if (!IsSamePath(sourceSetup, destinationSetup))
        {
            File.Copy(sourceSetup, destinationSetup, true);
        }
    }

    private static string[] FindFirefoxPaths()
    {
        var paths = new System.Collections.Generic.List<string>();
        string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string localPrograms = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs",
            "Mozilla Firefox",
            "firefox.exe");

        AddFirefoxCandidate(paths, Path.Combine(programFiles, "Mozilla Firefox", "firefox.exe"));
        if (!String.IsNullOrEmpty(programFilesX86))
        {
            AddFirefoxCandidate(paths, Path.Combine(programFilesX86, "Mozilla Firefox", "firefox.exe"));
        }
        AddFirefoxCandidate(paths, localPrograms);
        return paths.ToArray();
    }

    private static void AddFirefoxCandidate(System.Collections.Generic.List<string> paths, string candidate)
    {
        if (!File.Exists(candidate)) return;
        string resolved = Path.GetFullPath(candidate);
        foreach (string existing in paths)
        {
            if (String.Equals(existing, resolved, StringComparison.OrdinalIgnoreCase)) return;
        }
        paths.Add(resolved);
    }

    private sealed class FirefoxProfileOption
    {
        internal string Name;
        internal string Path;
        internal bool IsDefault;
        internal bool IsAllProfiles;
        internal int ProfileCount;

        public override string ToString()
        {
            if (IsAllProfiles) return "All profiles for this Windows account (" + ProfileCount + ")";
            return (IsDefault ? Name + " (Default)" : Name) + " — " + Path;
        }
    }

    private static FirefoxProfileOption[] FindFirefoxProfiles()
    {
        var profiles = new System.Collections.Generic.List<FirefoxProfileOption>();
        string profilesIni = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "Mozilla",
            "Firefox",
            "profiles.ini");
        if (!File.Exists(profilesIni)) return profiles.ToArray();

        string profilesRoot = Path.GetDirectoryName(profilesIni);
        string sectionName = null;
        var values = new System.Collections.Generic.Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        Action saveProfile = delegate
        {
            if (sectionName == null || !sectionName.StartsWith("Profile", StringComparison.OrdinalIgnoreCase)) return;
            string storedPath;
            if (!values.TryGetValue("Path", out storedPath) || String.IsNullOrWhiteSpace(storedPath)) return;

            string relative;
            string resolvedPath;
            try
            {
                bool isRelative = values.TryGetValue("IsRelative", out relative) && relative == "1";
                resolvedPath = Path.GetFullPath(isRelative
                    ? Path.Combine(profilesRoot, storedPath.Replace('/', Path.DirectorySeparatorChar))
                    : storedPath);
            }
            catch
            {
                return;
            }
            if (!Directory.Exists(resolvedPath) || !File.Exists(Path.Combine(resolvedPath, "prefs.js"))) return;

            string name;
            if (!values.TryGetValue("Name", out name) || String.IsNullOrWhiteSpace(name))
            {
                name = Path.GetFileName(resolvedPath.TrimEnd(Path.DirectorySeparatorChar));
            }
            string defaultValue;
            bool isDefault = values.TryGetValue("Default", out defaultValue) && defaultValue == "1";
            foreach (FirefoxProfileOption existing in profiles)
            {
                if (String.Equals(existing.Path, resolvedPath, StringComparison.OrdinalIgnoreCase))
                {
                    if (isDefault) existing.IsDefault = true;
                    return;
                }
            }
            profiles.Add(new FirefoxProfileOption { Name = name, Path = resolvedPath, IsDefault = isDefault });
        };

        foreach (string line in File.ReadAllLines(profilesIni))
        {
            string trimmed = line.Trim();
            if (trimmed.StartsWith("[", StringComparison.Ordinal) && trimmed.EndsWith("]", StringComparison.Ordinal))
            {
                saveProfile();
                sectionName = trimmed.Substring(1, trimmed.Length - 2);
                values = new System.Collections.Generic.Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                continue;
            }

            int separator = trimmed.IndexOf('=');
            if (separator > 0)
            {
                values[trimmed.Substring(0, separator).Trim()] = trimmed.Substring(separator + 1).Trim();
            }
        }
        saveProfile();
        profiles.Sort(delegate(FirefoxProfileOption first, FirefoxProfileOption second)
        {
            return second.IsDefault.CompareTo(first.IsDefault);
        });
        return profiles.ToArray();
    }

    private static bool IsFirefoxRunning()
    {
        try { return Process.GetProcessesByName("firefox").Length > 0; }
        catch { return false; }
    }

    private static void CreateShortcut(string shortcutPath, string targetPath, string description)
    {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) return;
        object shell = null;
        object shortcut = null;
        try
        {
            shell = Activator.CreateInstance(shellType);
            shortcut = shellType.InvokeMember(
                "CreateShortcut",
                BindingFlags.InvokeMethod,
                null,
                shell,
                new object[] { shortcutPath });
            Type shortcutType = shortcut.GetType();
            shortcutType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
            shortcutType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { Path.GetDirectoryName(targetPath) });
            shortcutType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { description });
            shortcutType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath + ",0" });
            shortcutType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
        }
        finally
        {
            if (shortcut != null && Marshal.IsComObject(shortcut)) Marshal.FinalReleaseComObject(shortcut);
            if (shell != null && Marshal.IsComObject(shell)) Marshal.FinalReleaseComObject(shell);
        }
    }

    private static void CreateSetupShortcut()
    {
        string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        string menuFolder = Path.Combine(programs, "SiteBar for Firefox");
        Directory.CreateDirectory(menuFolder);
        CreateShortcut(Path.Combine(menuFolder, "SiteBar Setup.lnk"), Path.Combine(ApplicationRoot, "SiteBarSetup.exe"), "Update or uninstall SiteBar");
    }

    private static void RemoveLegacyLaunchShortcuts()
    {
        string desktopShortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "SiteBar for Firefox.lnk");
        string menuFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "SiteBar for Firefox");
        foreach (string path in new[] {
            desktopShortcut,
            Path.Combine(menuFolder, "SiteBar for Firefox.lnk")
        })
        {
            if (File.Exists(path)) File.Delete(path);
        }
        if (Directory.Exists(menuFolder) && Directory.GetFileSystemEntries(menuFolder).Length == 0)
        {
            Directory.Delete(menuFolder);
        }
    }

    private static void RemoveShortcuts()
    {
        RemoveLegacyLaunchShortcuts();
        string menuFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "SiteBar for Firefox");
        string setupShortcut = Path.Combine(menuFolder, "SiteBar Setup.lnk");
        if (File.Exists(setupShortcut)) File.Delete(setupShortcut);
        if (Directory.Exists(menuFolder) && Directory.GetFileSystemEntries(menuFolder).Length == 0)
        {
            Directory.Delete(menuFolder);
        }
    }

    private sealed class SetupForm : Form
    {
        private readonly string sourceRoot = Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
        private readonly ComboBox firefoxPaths = new ComboBox();
        private readonly Button browseButton = new Button();
        private readonly ComboBox profileChoices = new ComboBox();
        private readonly Button browseProfileButton = new Button();
        private readonly System.Collections.Generic.List<FirefoxProfileOption> registeredProfiles = new System.Collections.Generic.List<FirefoxProfileOption>();
        private readonly CheckBox installConsent = new CheckBox();
        private readonly Button installButton = new Button();
        private readonly Button updateButton = new Button();
        private readonly Button uninstallButton = new Button();
        private readonly Button closeButton = new Button();
        private readonly Label heading = new Label();
        private readonly Label intro = new Label();
        private readonly Label firefoxLabel = new Label();
        private readonly Label profileLabel = new Label();
        private readonly TextBox details = new TextBox();
        private readonly Label status = new Label();
        private readonly ProgressBar progress = new ProgressBar();
        private bool busy;

        internal SetupForm()
        {
            Text = "SiteBar for Firefox Setup";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            ClientSize = new Size(700, 500);
            Font = new Font("Segoe UI", 9F);

            heading.SetBounds(24, 18, 650, 32);
            heading.Font = new Font("Segoe UI", 18F, FontStyle.Bold);
            heading.Text = "SiteBar for Firefox";

            intro.SetBounds(24, 55, 650, 46);
            intro.Text = "Keep website cards in a Firefox sidebar. Choose the Firefox profile where SiteBar should appear.";

            firefoxLabel.SetBounds(24, 112, 650, 22);
            firefoxLabel.Text = "Firefox installation";
            firefoxPaths.SetBounds(24, 137, 535, 28);
            firefoxPaths.DropDownStyle = ComboBoxStyle.DropDownList;
            firefoxPaths.SelectedIndexChanged += delegate { UpdateInstallButton(); };
            browseButton.SetBounds(570, 136, 104, 29);
            browseButton.Text = "Browse...";
            browseButton.Click += BrowseForFirefox;

            profileLabel.SetBounds(24, 178, 650, 20);
            profileLabel.Text = "Firefox profile";
            profileChoices.SetBounds(24, 201, 535, 28);
            profileChoices.DropDownStyle = ComboBoxStyle.DropDownList;
            profileChoices.DropDownWidth = 650;
            profileChoices.SelectedIndexChanged += delegate { UpdateInstallButton(); };
            browseProfileButton.SetBounds(570, 200, 104, 29);
            browseProfileButton.Text = "Browse...";
            browseProfileButton.Click += BrowseForProfile;

            details.SetBounds(24, 239, 650, 93);
            details.Multiline = true;
            details.ReadOnly = true;
            details.ScrollBars = ScrollBars.Vertical;
            details.Text = "Setup adds two AutoConfig files to the selected Firefox installation and disables the AutoConfig sandbox for that installation. SiteBar is installed only in the profile or profiles you choose; existing data and language are kept.\r\n\r\nThe installer will not overwrite existing AutoConfig or SiteBar files.";

            installConsent.SetBounds(24, 343, 650, 43);
            installConsent.Text = "I understand and accept these changes to the selected Firefox installation.";
            installConsent.CheckedChanged += delegate { UpdateInstallButton(); };

            status.SetBounds(24, 395, 650, 22);
            status.Text = "Close all Firefox windows before installing or uninstalling.";
            progress.SetBounds(24, 423, 650, 12);
            progress.Style = ProgressBarStyle.Marquee;
            progress.Visible = false;

            installButton.SetBounds(390, 454, 132, 32);
            installButton.Text = "Install";
            installButton.Click += InstallClicked;
            updateButton.SetBounds(354, 454, 104, 32);
            updateButton.Text = "Update files";
            updateButton.Click += UpdateClicked;
            uninstallButton.SetBounds(466, 454, 96, 32);
            uninstallButton.Text = "Uninstall";
            uninstallButton.Click += UninstallClicked;
            closeButton.SetBounds(574, 454, 100, 32);
            closeButton.Text = "Close";
            closeButton.DialogResult = DialogResult.Cancel;
            CancelButton = closeButton;

            Controls.AddRange(new Control[] {
                heading, intro, firefoxLabel, firefoxPaths, browseButton,
                profileLabel, profileChoices, browseProfileButton, details, installConsent, status,
                progress, installButton, updateButton,
                uninstallButton, closeButton
            });

            foreach (string path in FindFirefoxPaths()) firefoxPaths.Items.Add(path);
            if (firefoxPaths.Items.Count == 1) firefoxPaths.SelectedIndex = 0;
            if (firefoxPaths.Items.Count > 1)
            {
                intro.Text = "More than one Firefox installation was found. Choose the one to use for SiteBar.";
            }

            FirefoxProfileOption[] detectedProfiles = FindFirefoxProfiles();
            foreach (FirefoxProfileOption profile in detectedProfiles)
            {
                registeredProfiles.Add(profile);
                profileChoices.Items.Add(profile);
            }
            if (registeredProfiles.Count > 0)
            {
                profileChoices.Items.Add(new FirefoxProfileOption
                {
                    Name = "All profiles",
                    IsAllProfiles = true,
                    ProfileCount = registeredProfiles.Count
                });
                profileChoices.SelectedIndex = 0;
            }
            else intro.Text = "No registered Firefox profile was found. Use Browse to select an existing profile folder.";

            RefreshInstalledState();
            AcceptButton = installButton;
        }

        private bool IsInstalled
        {
            get { return File.Exists(ManifestPath); }
        }

        private string SelectedFirefoxPath
        {
            get { return firefoxPaths.SelectedItem as string; }
        }

        private string SelectedProfilePath
        {
            get
            {
                FirefoxProfileOption profile = profileChoices.SelectedItem as FirefoxProfileOption;
                return profile == null || profile.IsAllProfiles ? null : profile.Path;
            }
        }

        private bool IsAllProfilesSelected
        {
            get
            {
                FirefoxProfileOption profile = profileChoices.SelectedItem as FirefoxProfileOption;
                return profile != null && profile.IsAllProfiles;
            }
        }

        private void RefreshInstalledState()
        {
            bool installed = IsInstalled;
            firefoxLabel.Visible = !installed;
            firefoxPaths.Visible = !installed;
            browseButton.Visible = !installed;
            profileLabel.Visible = !installed;
            profileChoices.Visible = !installed;
            browseProfileButton.Visible = !installed;
            details.SetBounds(24, installed ? 112 : 239, 650, installed ? 205 : 93);
            installConsent.Visible = !installed;
            installButton.Visible = !installed;
            updateButton.Visible = installed;
            uninstallButton.Visible = installed;
            closeButton.SetBounds(574, 454, 100, 32);
            heading.Text = installed ? "SiteBar is installed" : "SiteBar for Firefox";
            if (installed)
            {
                string firefoxExe = ReadSavedPath("firefox.path");
                string selectedProfiles = ReadSavedPath("profiles.path");
                if (String.IsNullOrEmpty(selectedProfiles)) selectedProfiles = ReadSavedPath("profile.path");
                intro.Text = "Manage SiteBar in the Firefox profile or profiles selected during setup.";
                details.Text = "Firefox: " + (String.IsNullOrEmpty(firefoxExe) ? "(path not recorded)" : firefoxExe) +
                    "\r\n\r\nFirefox profile(s): " + (String.IsNullOrEmpty(selectedProfiles) ? "(path not recorded)" : selectedProfiles.Replace(Environment.NewLine, "; ")) +
                    "\r\n\r\nSiteBar loads automatically whenever you open Firefox with one of these profiles. Update files copies the current SiteBar files into the app folder. Uninstall removes SiteBar's files while preserving profile data.";
                updateButton.Enabled = HasCompleteSourceBundle(ApplicationRoot) || HasCompleteSourceBundle(sourceRoot);
                status.Text = updateButton.Enabled ? "Updates do not reinstall AutoConfig." : "The local SiteBar app files are missing. Run Setup from the downloaded package to restore them.";
            }
            else
            {
                status.Text = "Close all Firefox windows before installing or uninstalling.";
                UpdateInstallButton();
            }
        }

        private static string ReadSavedPath(string fileName)
        {
            string path = Path.Combine(LocalDataRoot, fileName);
            return File.Exists(path) ? File.ReadAllText(path).Trim() : "";
        }

        private void UpdateInstallButton()
        {
            FirefoxProfileOption selectedProfile = profileChoices.SelectedItem as FirefoxProfileOption;
            string profilePath = SelectedProfilePath;
            bool validProfile = selectedProfile != null && (selectedProfile.IsAllProfiles
                ? registeredProfiles.Count > 0
                : !String.IsNullOrEmpty(profilePath) && Directory.Exists(profilePath) && File.Exists(Path.Combine(profilePath, "prefs.js")));
            installButton.Enabled = !busy && installConsent.Checked &&
                !String.IsNullOrEmpty(SelectedFirefoxPath) && File.Exists(SelectedFirefoxPath) && validProfile;
        }

        private void BrowseForFirefox(object sender, EventArgs eventArgs)
        {
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = "Select Firefox";
                dialog.Filter = "Firefox (firefox.exe)|firefox.exe|Applications (*.exe)|*.exe";
                dialog.CheckFileExists = true;
                dialog.FileName = "firefox.exe";
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                if (!String.Equals(Path.GetFileName(dialog.FileName), "firefox.exe", StringComparison.OrdinalIgnoreCase))
                {
                    MessageBox.Show(this, "Choose the Firefox application file named firefox.exe.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                int existing = firefoxPaths.Items.IndexOf(dialog.FileName);
                if (existing < 0)
                {
                    firefoxPaths.Items.Add(Path.GetFullPath(dialog.FileName));
                    existing = firefoxPaths.Items.Count - 1;
                }
                firefoxPaths.SelectedIndex = existing;
            }
        }

        private void BrowseForProfile(object sender, EventArgs eventArgs)
        {
            using (var dialog = new FolderBrowserDialog())
            {
                dialog.Description = "Select an existing Firefox profile folder containing prefs.js.";
                dialog.ShowNewFolderButton = false;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                string selectedPath = Path.GetFullPath(dialog.SelectedPath);
                if (!File.Exists(Path.Combine(selectedPath, "prefs.js")))
                {
                    MessageBox.Show(this, "This folder does not contain prefs.js and does not appear to be a Firefox profile.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }

                int existingIndex = -1;
                for (int index = 0; index < profileChoices.Items.Count; index++)
                {
                    FirefoxProfileOption existing = profileChoices.Items[index] as FirefoxProfileOption;
                    if (existing != null && String.Equals(existing.Path, selectedPath, StringComparison.OrdinalIgnoreCase))
                    {
                        existingIndex = index;
                        break;
                    }
                }
                if (existingIndex < 0)
                {
                    string name = Path.GetFileName(selectedPath.TrimEnd(Path.DirectorySeparatorChar));
                    profileChoices.Items.Add(new FirefoxProfileOption { Name = name, Path = selectedPath });
                    existingIndex = profileChoices.Items.Count - 1;
                }
                profileChoices.SelectedIndex = existingIndex;
            }
        }

        private void InstallClicked(object sender, EventArgs eventArgs)
        {
            if (IsFirefoxRunning())
            {
                MessageBox.Show(this, "Close all Firefox windows and try again.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (!HasCompleteSourceBundle(sourceRoot))
            {
                MessageBox.Show(this, "This package is incomplete. Extract the full SiteBar package and run Setup again.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            string selectedProfilePath = SelectedProfilePath;
            if (!IsAllProfilesSelected &&
                (String.IsNullOrEmpty(selectedProfilePath) ||
                !Directory.Exists(selectedProfilePath) ||
                !File.Exists(Path.Combine(selectedProfilePath, "prefs.js"))))
            {
                MessageBox.Show(this, "Select an existing Firefox profile containing prefs.js.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            try
            {
                CopyPackage(sourceRoot);
            }
            catch (Exception error)
            {
                MessageBox.Show(this, "SiteBar files could not be prepared.\r\n\r\n" + error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            StartElevatedAction(IsAllProfilesSelected ? "--worker-install-all" : "--worker-install", SelectedFirefoxPath, selectedProfilePath);
        }

        private void UpdateClicked(object sender, EventArgs eventArgs)
        {
            try
            {
                if (HasCompleteSourceBundle(sourceRoot)) CopyPackage(sourceRoot);
                else if (!HasCompleteSourceBundle(ApplicationRoot))
                {
                    MessageBox.Show(this, "The SiteBar app files could not be found. Run Setup from the downloaded package.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                RemoveLegacyLaunchShortcuts();
                CreateSetupShortcut();
                status.Text = "Files updated. Restart Firefox to load the updated SiteBar files.";
            }
            catch (Exception error)
            {
                MessageBox.Show(this, "SiteBar files could not be updated.\r\n\r\n" + error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void UninstallClicked(object sender, EventArgs eventArgs)
        {
            if (IsFirefoxRunning())
            {
                MessageBox.Show(this, "Close all Firefox windows and try again.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            DialogResult answer = MessageBox.Show(
                this,
                "Remove SiteBar's AutoConfig files and its files from the selected Firefox profile or profiles? Profile data, including history, cookies, and saved logins, will be kept.",
                "Uninstall SiteBar",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning);
            if (answer != DialogResult.Yes) return;
            StartElevatedAction("--worker-uninstall", "", "");
        }

        private void StartElevatedAction(string action, string firefoxPath, string profilePath)
        {
            if (busy) return;
            busy = true;
            installButton.Enabled = false;
            updateButton.Enabled = false;
            uninstallButton.Enabled = false;
            closeButton.Enabled = false;
            status.Text = action.StartsWith("--worker-install", StringComparison.Ordinal)
                ? "Waiting for Windows approval and installing..."
                : "Waiting for Windows approval and uninstalling...";
            progress.Visible = true;

            var worker = new BackgroundWorker();
            worker.DoWork += delegate(object sender, DoWorkEventArgs eventArgs)
            {
                try
                {
                    string setupExe = Path.Combine(ApplicationRoot, "SiteBarSetup.exe");
                    var start = new ProcessStartInfo
                    {
                        FileName = setupExe,
                        Arguments = action +
                            (String.IsNullOrEmpty(firefoxPath) ? "" : " " + QuoteArgument(firefoxPath)) +
                            (String.IsNullOrEmpty(profilePath) ? "" : " " + QuoteArgument(profilePath)),
                        UseShellExecute = true,
                        Verb = "runas",
                        WindowStyle = ProcessWindowStyle.Hidden
                    };
                    using (Process process = Process.Start(start))
                    {
                        process.WaitForExit();
                        eventArgs.Result = process.ExitCode;
                    }
                }
                catch (Win32Exception error)
                {
                    if (error.NativeErrorCode == 1223) eventArgs.Result = -1;
                    else eventArgs.Result = error;
                }
                catch (Exception error)
                {
                    eventArgs.Result = error;
                }
            };
            worker.RunWorkerCompleted += WorkerCompleted;
            worker.RunWorkerAsync();
        }

        private void WorkerCompleted(object sender, RunWorkerCompletedEventArgs eventArgs)
        {
            busy = false;
            progress.Visible = false;
            closeButton.Enabled = true;
            if (eventArgs.Error != null)
            {
                status.Text = "Setup could not be completed.";
                EnableActionButtons();
                MessageBox.Show(this, "SiteBar setup could not be completed.\r\n\r\n" + eventArgs.Error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            if (eventArgs.Result is Exception)
            {
                Exception workerError = (Exception)eventArgs.Result;
                status.Text = "Setup could not be completed.";
                EnableActionButtons();
                MessageBox.Show(this, "SiteBar setup could not be completed.\r\n\r\n" + workerError.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            int result = (int)eventArgs.Result;
            if (result == -1)
            {
                status.Text = "Windows approval was cancelled.";
                EnableActionButtons();
                return;
            }
            if (result != 0)
            {
                string logPath = Path.Combine(LocalDataRoot, "setup.log");
                string log = File.Exists(logPath) ? File.ReadAllText(logPath) : "No setup log is available.";
                status.Text = "Setup could not be completed.";
                EnableActionButtons();
                MessageBox.Show(this, "SiteBar setup could not be completed.\r\n\r\n" + log + "\r\nDetails: " + logPath, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            if (IsInstalled)
            {
                RemoveLegacyLaunchShortcuts();
                CreateSetupShortcut();
                RefreshInstalledState();
                status.Text = "Installation complete. Open Firefox with a profile selected during setup to use SiteBar.";
            }
            else
            {
                RemoveShortcuts();
                status.Text = "SiteBar was uninstalled. The selected Firefox profile data was kept.";
                RefreshInstalledState();
            }
        }

        private void EnableActionButtons()
        {
            installButton.Enabled = !IsInstalled && installConsent.Checked && !String.IsNullOrEmpty(SelectedFirefoxPath);
            updateButton.Enabled = IsInstalled;
            uninstallButton.Enabled = IsInstalled;
        }
    }

    private static bool HasCompleteSourceBundle(string root)
    {
        return File.Exists(Path.Combine(root, "SiteBarSetup.exe")) &&
            File.Exists(Path.Combine(root, "installer", "Install-SiteBar.ps1")) &&
            File.Exists(Path.Combine(root, "installer", "Uninstall-SiteBar.ps1")) &&
            File.Exists(Path.Combine(root, "installer", "firefox", "mozilla.cfg")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "sitebar.uc.js"));
    }
}
