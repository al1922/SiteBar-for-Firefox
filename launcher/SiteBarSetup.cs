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
            return RunInstaller(true, args.Length > 1 ? args[1] : "");
        }
        if (args.Length > 0 && args[0] == "--worker-uninstall")
        {
            return RunInstaller(false, "");
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm());
        return 0;
    }

    private static int RunInstaller(bool install, string firefoxPath)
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
        CopyDirectory(Path.Combine(sourceRoot, "launcher"), Path.Combine(ApplicationRoot, "launcher"));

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

    private static void CreateShortcuts()
    {
        string launcherPath = Path.Combine(ApplicationRoot, "launcher", "SiteBarFirefoxLauncher.exe");
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        string menuFolder = Path.Combine(programs, "SiteBar for Firefox");
        Directory.CreateDirectory(menuFolder);
        CreateShortcut(Path.Combine(desktop, "SiteBar for Firefox.lnk"), launcherPath, "Open SiteBar in Firefox");
        CreateShortcut(Path.Combine(menuFolder, "SiteBar for Firefox.lnk"), launcherPath, "Open SiteBar in Firefox");
        CreateShortcut(Path.Combine(menuFolder, "SiteBar Setup.lnk"), Path.Combine(ApplicationRoot, "SiteBarSetup.exe"), "Update or uninstall SiteBar");
    }

    private static void RemoveShortcuts()
    {
        string desktopShortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "SiteBar for Firefox.lnk");
        string menuFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "SiteBar for Firefox");
        foreach (string path in new[] {
            desktopShortcut,
            Path.Combine(menuFolder, "SiteBar for Firefox.lnk"),
            Path.Combine(menuFolder, "SiteBar Setup.lnk")
        })
        {
            if (File.Exists(path)) File.Delete(path);
        }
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
        private readonly CheckBox installConsent = new CheckBox();
        private readonly Button installButton = new Button();
        private readonly Button updateButton = new Button();
        private readonly Button launchButton = new Button();
        private readonly Button uninstallButton = new Button();
        private readonly Button closeButton = new Button();
        private readonly Label heading = new Label();
        private readonly Label intro = new Label();
        private readonly Label firefoxLabel = new Label();
        private readonly Label profileLabel = new Label();
        private readonly TextBox profilePath = new TextBox();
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
            intro.Text = "Keep website cards in a separate Firefox sidebar. Setup creates a dedicated profile and leaves your regular Firefox data in place.";

            firefoxLabel.SetBounds(24, 112, 650, 22);
            firefoxLabel.Text = "Firefox installation";
            firefoxPaths.SetBounds(24, 137, 535, 28);
            firefoxPaths.DropDownStyle = ComboBoxStyle.DropDownList;
            firefoxPaths.SelectedIndexChanged += delegate { UpdateInstallButton(); };
            browseButton.SetBounds(570, 136, 104, 29);
            browseButton.Text = "Browse...";
            browseButton.Click += BrowseForFirefox;

            profileLabel.SetBounds(24, 178, 650, 20);
            profileLabel.Text = "Dedicated SiteBar profile";
            profilePath.SetBounds(24, 201, 650, 25);
            profilePath.ReadOnly = true;
            profilePath.Text = Path.Combine(LocalDataRoot, "FirefoxProfile");

            details.SetBounds(24, 239, 650, 93);
            details.Multiline = true;
            details.ReadOnly = true;
            details.ScrollBars = ScrollBars.Vertical;
            details.Text = "Setup adds two AutoConfig files to the selected Firefox installation and disables the AutoConfig sandbox for that installation. SiteBar's loader runs only in its dedicated profile.\r\n\r\nThe installer will not overwrite existing AutoConfig files.";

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
            updateButton.SetBounds(244, 454, 104, 32);
            updateButton.Text = "Update files";
            updateButton.Click += UpdateClicked;
            launchButton.SetBounds(354, 454, 112, 32);
            launchButton.Text = "Open SiteBar";
            launchButton.Click += LaunchClicked;
            uninstallButton.SetBounds(472, 454, 96, 32);
            uninstallButton.Text = "Uninstall";
            uninstallButton.Click += UninstallClicked;
            closeButton.SetBounds(574, 454, 100, 32);
            closeButton.Text = "Close";
            closeButton.DialogResult = DialogResult.Cancel;
            CancelButton = closeButton;

            Controls.AddRange(new Control[] {
                heading, intro, firefoxLabel, firefoxPaths, browseButton,
                profileLabel, profilePath, details, installConsent, status,
                progress, installButton, updateButton, launchButton,
                uninstallButton, closeButton
            });

            foreach (string path in FindFirefoxPaths()) firefoxPaths.Items.Add(path);
            if (firefoxPaths.Items.Count == 1) firefoxPaths.SelectedIndex = 0;
            if (firefoxPaths.Items.Count > 1)
            {
                intro.Text = "More than one Firefox installation was found. Choose the one to use for SiteBar.";
            }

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

        private void RefreshInstalledState()
        {
            bool installed = IsInstalled;
            bool hasAppBundle = File.Exists(Path.Combine(ApplicationRoot, "launcher", "SiteBarFirefoxLauncher.exe"));
            firefoxLabel.Visible = !installed;
            firefoxPaths.Visible = !installed;
            browseButton.Visible = !installed;
            profileLabel.Visible = !installed;
            profilePath.Visible = !installed;
            details.SetBounds(24, installed ? 112 : 239, 650, installed ? 205 : 93);
            installConsent.Visible = !installed;
            installButton.Visible = !installed;
            updateButton.Visible = installed;
            launchButton.Visible = installed;
            uninstallButton.Visible = installed;
            closeButton.SetBounds(installed ? 556 : 556, 454, 118, 32);
            heading.Text = installed ? "SiteBar is installed" : "SiteBar for Firefox";
            if (installed)
            {
                string firefoxExe = ReadSavedPath("firefox.path");
                string selectedProfile = ReadSavedPath("profile.path");
                intro.Text = "Manage your SiteBar installation. Your regular Firefox profile remains separate.";
                details.Text = "Firefox: " + (String.IsNullOrEmpty(firefoxExe) ? "(path not recorded)" : firefoxExe) +
                    "\r\n\r\nSiteBar profile: " + (String.IsNullOrEmpty(selectedProfile) ? "(path not recorded)" : selectedProfile) +
                    "\r\n\r\nUpdate files copies the current SiteBar files into the app folder. Open SiteBar to start Firefox. Uninstall removes SiteBar's Firefox integration and shortcuts while preserving profile data.";
                updateButton.Enabled = hasAppBundle || HasCompleteSourceBundle(sourceRoot);
                launchButton.Enabled = File.Exists(Path.Combine(ApplicationRoot, "launcher", "SiteBarFirefoxLauncher.exe"));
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
            installButton.Enabled = !busy && installConsent.Checked &&
                !String.IsNullOrEmpty(SelectedFirefoxPath) && File.Exists(SelectedFirefoxPath);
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

            try
            {
                CopyPackage(sourceRoot);
            }
            catch (Exception error)
            {
                MessageBox.Show(this, "SiteBar files could not be prepared.\r\n\r\n" + error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            StartElevatedAction("--worker-install", SelectedFirefoxPath);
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
                CreateShortcuts();
                status.Text = "Files updated. Close and reopen SiteBar Firefox to load them.";
            }
            catch (Exception error)
            {
                MessageBox.Show(this, "SiteBar files could not be updated.\r\n\r\n" + error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void LaunchClicked(object sender, EventArgs eventArgs)
        {
            string launcherPath = Path.Combine(ApplicationRoot, "launcher", "SiteBarFirefoxLauncher.exe");
            if (!File.Exists(launcherPath))
            {
                MessageBox.Show(this, "The SiteBar launcher is missing. Run Setup from the downloaded package to restore it.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = launcherPath,
                    WorkingDirectory = Path.GetDirectoryName(launcherPath),
                    UseShellExecute = true
                });
            }
            catch (Exception error)
            {
                MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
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
                "Remove SiteBar's AutoConfig files and its files from the dedicated Firefox profile? The profile itself, its history, cookies, and saved logins will be kept.",
                "Uninstall SiteBar",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning);
            if (answer != DialogResult.Yes) return;
            StartElevatedAction("--worker-uninstall", "");
        }

        private void StartElevatedAction(string action, string firefoxPath)
        {
            if (busy) return;
            busy = true;
            installButton.Enabled = false;
            updateButton.Enabled = false;
            launchButton.Enabled = false;
            uninstallButton.Enabled = false;
            closeButton.Enabled = false;
            status.Text = action == "--worker-install" ? "Waiting for Windows approval and installing..." : "Waiting for Windows approval and uninstalling...";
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
                        Arguments = action + (String.IsNullOrEmpty(firefoxPath) ? "" : " " + QuoteArgument(firefoxPath)),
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
                try { CreateShortcuts(); }
                catch (Exception error)
                {
                    MessageBox.Show(this, "SiteBar was installed, but shortcuts could not be created. You can open the launcher from the SiteBar app folder.\r\n\r\n" + error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
                RefreshInstalledState();
                status.Text = "Installation complete. Use Open SiteBar or the desktop shortcut.";
            }
            else
            {
                RemoveShortcuts();
                status.Text = "SiteBar was uninstalled. The dedicated Firefox profile and its data were kept.";
                RefreshInstalledState();
            }
        }

        private void EnableActionButtons()
        {
            installButton.Enabled = !IsInstalled && installConsent.Checked && !String.IsNullOrEmpty(SelectedFirefoxPath);
            updateButton.Enabled = IsInstalled;
            launchButton.Enabled = IsInstalled && File.Exists(Path.Combine(ApplicationRoot, "launcher", "SiteBarFirefoxLauncher.exe"));
            uninstallButton.Enabled = IsInstalled;
        }
    }

    private static bool HasCompleteSourceBundle(string root)
    {
        return File.Exists(Path.Combine(root, "SiteBarSetup.exe")) &&
            File.Exists(Path.Combine(root, "installer", "Install-SiteBar.ps1")) &&
            File.Exists(Path.Combine(root, "installer", "Uninstall-SiteBar.ps1")) &&
            File.Exists(Path.Combine(root, "installer", "firefox", "mozilla.cfg")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "sitebar.uc.js")) &&
            File.Exists(Path.Combine(root, "launcher", "SiteBarFirefoxLauncher.exe"));
    }
}
