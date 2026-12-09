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

        string sourceSetup = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
        if (!String.Equals(Path.GetDirectoryName(sourceSetup), Path.GetFullPath(sourceRoot), StringComparison.OrdinalIgnoreCase))
        {
            sourceSetup = Path.Combine(sourceRoot, "SiteBarSetup.exe");
        }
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
            if (IsAllProfiles) return "All profiles (recommended) — " + ProfileCount + " found";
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

    private static int RepairStaleFirefoxShortcuts(string firefoxExe)
    {
        if (String.IsNullOrEmpty(firefoxExe) || !File.Exists(firefoxExe)) return 0;

        string pinnedTaskbar = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");
        string[] roots = {
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            Environment.GetFolderPath(Environment.SpecialFolder.Programs),
            pinnedTaskbar
        };
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) return 0;

        object shell = null;
        int repairedCount = 0;
        try
        {
            shell = Activator.CreateInstance(shellType);
            foreach (string root in roots)
            {
                if (String.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
                string[] shortcutPaths;
                try { shortcutPaths = Directory.GetFiles(root, "*.lnk", SearchOption.AllDirectories); }
                catch { continue; }

                foreach (string shortcutPath in shortcutPaths)
                {
                    object shortcut = null;
                    try
                    {
                        shortcut = shellType.InvokeMember(
                            "CreateShortcut",
                            BindingFlags.InvokeMethod,
                            null,
                            shell,
                            new object[] { shortcutPath });
                        Type shortcutType = shortcut.GetType();
                        string oldTarget = Convert.ToString(shortcutType.InvokeMember(
                            "TargetPath", BindingFlags.GetProperty, null, shortcut, null)) ?? "";
                        string targetName = Path.GetFileName(oldTarget);
                        bool isFirefoxShortcut =
                            String.Equals(targetName, "firefox.exe", StringComparison.OrdinalIgnoreCase) ||
                            String.Equals(targetName, "private_browsing.exe", StringComparison.OrdinalIgnoreCase);
                        bool isStaleTarget = !File.Exists(oldTarget) ||
                            oldTarget.IndexOf(".sitebar-poc", StringComparison.OrdinalIgnoreCase) >= 0;
                        if (!isFirefoxShortcut || !isStaleTarget) continue;

                        string arguments = Convert.ToString(shortcutType.InvokeMember(
                            "Arguments", BindingFlags.GetProperty, null, shortcut, null)) ?? "";
                        if (String.Equals(targetName, "private_browsing.exe", StringComparison.OrdinalIgnoreCase) &&
                            arguments.IndexOf("-private-window", StringComparison.OrdinalIgnoreCase) < 0)
                        {
                            arguments = (arguments + " -private-window").Trim();
                        }

                        shortcutType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { firefoxExe });
                        shortcutType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { Path.GetDirectoryName(firefoxExe) });
                        shortcutType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { firefoxExe + ",0" });
                        shortcutType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { arguments });
                        shortcutType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
                        repairedCount++;
                    }
                    catch
                    {
                    }
                    finally
                    {
                        if (shortcut != null && Marshal.IsComObject(shortcut)) Marshal.FinalReleaseComObject(shortcut);
                    }
                }
            }
            if (ReplaceDesktopFirefoxLauncher(firefoxExe)) repairedCount++;
        }
        finally
        {
            if (shell != null && Marshal.IsComObject(shell)) Marshal.FinalReleaseComObject(shell);
        }
        return repairedCount;
    }

    private static bool ReplaceDesktopFirefoxLauncher(string firefoxExe)
    {
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string desktopLauncher = Path.Combine(desktop, "Firefox.exe");
        if (!File.Exists(desktopLauncher)) return false;

        FileVersionInfo version = FileVersionInfo.GetVersionInfo(desktopLauncher);
        if (!String.Equals(version.ProductName, "Firefox", StringComparison.OrdinalIgnoreCase) ||
            !String.Equals(version.OriginalFilename, "desktop-launcher.exe", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        string shortcutPath = Path.Combine(desktop, "Firefox.lnk");
        string backupDirectory = Path.Combine(LocalDataRoot, "Backups");
        Directory.CreateDirectory(backupDirectory);
        string backupPath = Path.Combine(
            backupDirectory,
            "Firefox-desktop-launcher-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".exe");
        if (File.Exists(backupPath)) return false;

        bool hadShortcut = File.Exists(shortcutPath);
        string shortcutBackupPath = null;
        if (hadShortcut)
        {
            shortcutBackupPath = Path.Combine(
                backupDirectory,
                "Firefox-desktop-shortcut-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".lnk");
            if (File.Exists(shortcutBackupPath)) return false;
            File.Copy(shortcutPath, shortcutBackupPath, false);
        }

        try
        {
            File.Move(desktopLauncher, backupPath);
            CreateShortcut(shortcutPath, firefoxExe, "Open Firefox");
            return true;
        }
        catch
        {
            if (!File.Exists(desktopLauncher) && File.Exists(backupPath))
            {
                File.Move(backupPath, desktopLauncher);
            }
            if (!hadShortcut && File.Exists(shortcutPath)) File.Delete(shortcutPath);
            else if (hadShortcut && shortcutBackupPath != null && File.Exists(shortcutBackupPath))
            {
                File.Copy(shortcutBackupPath, shortcutPath, true);
            }
            return false;
        }
    }

    private static bool EnsureDesktopFirefoxShortcut(string firefoxExe)
    {
        if (String.IsNullOrEmpty(firefoxExe) || !File.Exists(firefoxExe)) return false;

        string shortcutPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            "Firefox.lnk");
        if (!File.Exists(shortcutPath))
        {
            CreateShortcut(shortcutPath, firefoxExe, "Open Firefox");
            if (!File.Exists(shortcutPath)) return false;
            NotifyShellOfShortcutChange();
            return true;
        }

        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) return false;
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
            string oldTarget = Convert.ToString(shortcutType.InvokeMember(
                "TargetPath", BindingFlags.GetProperty, null, shortcut, null)) ?? "";
            string targetName = Path.GetFileName(oldTarget);
            bool pointsToFirefox =
                String.Equals(targetName, "firefox.exe", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(targetName, "private_browsing.exe", StringComparison.OrdinalIgnoreCase);
            bool isStale = !File.Exists(oldTarget) ||
                oldTarget.IndexOf(".sitebar-poc", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!isStale || (File.Exists(oldTarget) && !pointsToFirefox)) return false;

            string arguments = Convert.ToString(shortcutType.InvokeMember(
                "Arguments", BindingFlags.GetProperty, null, shortcut, null)) ?? "";
            if (String.Equals(targetName, "private_browsing.exe", StringComparison.OrdinalIgnoreCase) &&
                arguments.IndexOf("-private-window", StringComparison.OrdinalIgnoreCase) < 0)
            {
                arguments = (arguments + " -private-window").Trim();
            }
            shortcutType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { firefoxExe });
            shortcutType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { Path.GetDirectoryName(firefoxExe) });
            shortcutType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "Open Firefox" });
            shortcutType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { firefoxExe + ",0" });
            shortcutType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { arguments });
            shortcutType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            NotifyShellOfShortcutChange();
            return true;
        }
        catch
        {
            return false;
        }
        finally
        {
            if (shortcut != null && Marshal.IsComObject(shortcut)) Marshal.FinalReleaseComObject(shortcut);
            if (shell != null && Marshal.IsComObject(shell)) Marshal.FinalReleaseComObject(shell);
        }
    }

    private static void NotifyShellOfShortcutChange()
    {
        try { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }
        catch { }
    }

    [DllImport("shell32.dll")]
    private static extern void SHChangeNotify(int eventId, uint flags, IntPtr item1, IntPtr item2);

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
        private readonly Label closeFirefoxTitle = new Label();
        private readonly Label heading = new Label();
        private readonly Label intro = new Label();
        private readonly Label firefoxLabel = new Label();
        private readonly Label profileLabel = new Label();
        private readonly Label profilesHint = new Label();
        private readonly TextBox details = new TextBox();
        private readonly Label status = new Label();
        private readonly ProgressBar progress = new ProgressBar();
        private bool busy;
        private string firefoxPathBeforeUninstall = "";

        internal SetupForm()
        {
            Text = "SiteBar for Firefox Setup";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            ClientSize = new Size(620, 440);
            Font = new Font("Segoe UI", 9F);

            heading.SetBounds(20, 16, 580, 26);
            heading.Font = new Font("Segoe UI", 15F, FontStyle.Bold);
            heading.Text = "SiteBar for Firefox";

            intro.SetBounds(20, 47, 580, 24);
            intro.Text = "Add your favorite websites to the Firefox sidebar.";

            closeFirefoxTitle.SetBounds(20, 80, 580, 20);
            closeFirefoxTitle.Text = "Close all Firefox windows before installing or uninstalling.";
            closeFirefoxTitle.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            closeFirefoxTitle.ForeColor = Color.FromArgb(173, 86, 0);

            firefoxLabel.SetBounds(20, 116, 580, 19);
            firefoxLabel.Text = "Firefox installation";
            firefoxPaths.SetBounds(20, 137, 470, 25);
            firefoxPaths.DropDownStyle = ComboBoxStyle.DropDownList;
            firefoxPaths.SelectedIndexChanged += delegate { UpdateInstallButton(); };
            browseButton.SetBounds(500, 136, 100, 27);
            browseButton.Text = "Browse...";
            browseButton.Click += BrowseForFirefox;

            profileLabel.SetBounds(20, 177, 580, 19);
            profileLabel.Text = "Install SiteBar into";
            profileChoices.SetBounds(20, 198, 470, 25);
            profileChoices.DropDownStyle = ComboBoxStyle.DropDownList;
            profileChoices.DropDownWidth = 580;
            profileChoices.SelectedIndexChanged += delegate { UpdateInstallButton(); UpdateProfilesHint(); };
            browseProfileButton.SetBounds(500, 197, 100, 27);
            browseProfileButton.Text = "Browse...";
            browseProfileButton.Click += BrowseForProfile;

            profilesHint.SetBounds(20, 227, 580, 18);
            details.Multiline = true;
            details.ReadOnly = true;
            details.ScrollBars = ScrollBars.None;
            details.WordWrap = true;
            details.BorderStyle = BorderStyle.FixedSingle;
            details.SetBounds(20, 250, 580, 72);
            details.Text = "SiteBar adds a sidebar to Firefox by changing two startup files. Your bookmarks, passwords, history, and language stay unchanged. If those files already contain another custom setup, Setup stops without changing them.";

            installConsent.SetBounds(20, 334, 580, 25);
            installConsent.Text = "I understand Setup will change Firefox startup settings to load the SiteBar sidebar.";
            installConsent.CheckedChanged += delegate { UpdateInstallButton(); };

            status.SetBounds(20, 367, 580, 18);
            status.Text = "Choose a Firefox installation and profile.";
            progress.SetBounds(20, 390, 580, 5);
            progress.Style = ProgressBarStyle.Marquee;
            progress.Visible = false;

            installButton.SetBounds(380, 400, 110, 30);
            installButton.Text = "Install";
            installButton.Click += InstallClicked;
            updateButton.SetBounds(260, 400, 110, 30);
            updateButton.Text = "Update files";
            updateButton.Click += UpdateClicked;
            uninstallButton.SetBounds(380, 400, 110, 30);
            uninstallButton.Text = "Uninstall";
            uninstallButton.Click += UninstallClicked;
            closeButton.SetBounds(500, 400, 100, 30);
            closeButton.Text = "Close";
            closeButton.DialogResult = DialogResult.Cancel;
            closeButton.Click += delegate { Close(); };
            CancelButton = closeButton;

            Controls.AddRange(new Control[] {
                heading, intro, firefoxLabel, firefoxPaths, browseButton,
                closeFirefoxTitle, profileLabel, profileChoices, browseProfileButton, profilesHint, details, installConsent, status,
                progress, installButton, updateButton,
                uninstallButton, closeButton
            });

            foreach (string path in FindFirefoxPaths()) firefoxPaths.Items.Add(path);
            if (firefoxPaths.Items.Count == 1) firefoxPaths.SelectedIndex = 0;
            if (firefoxPaths.Items.Count > 1)
            {
                intro.Text = "More than one Firefox installation was found. Choose the one where SiteBar should be installed.";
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
                profileChoices.SelectedIndex = profileChoices.Items.Count - 1;
            }
            else
            {
                intro.Text = "No Firefox profiles were detected. Use Browse to select an existing profile.";
            }

            UpdateProfilesHint();
            RefreshInstalledState();
            AcceptButton = installButton;
        }

        private void UpdateProfilesHint()
        {
            FirefoxProfileOption selected = profileChoices.SelectedItem as FirefoxProfileOption;
            if (selected == null)
            {
                profilesHint.Text = "Choose an existing Firefox profile to continue.";
            }
            else if (selected.IsAllProfiles)
            {
                profilesHint.Text = "SiteBar will be installed in all " + selected.ProfileCount + " detected profiles. This is the default.";
            }
            else
            {
                profilesHint.Text = "SiteBar will be installed only in this profile. Choose All profiles to include the others.";
            }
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
            details.SetBounds(20, installed ? 112 : 250, 580, installed ? 235 : 72);
            details.ScrollBars = installed ? ScrollBars.Vertical : ScrollBars.None;
            installConsent.Visible = !installed;
            installButton.Visible = !installed;
            updateButton.Visible = installed;
            uninstallButton.Visible = installed;
            profilesHint.Visible = !installed;
            closeButton.SetBounds(500, 400, 100, 30);
            closeButton.Text = installed ? "Close" : "Cancel";
            heading.Text = installed ? "SiteBar is installed" : "SiteBar for Firefox";
            if (installed)
            {
                string firefoxExe = ReadSavedPath("firefox.path");
                string selectedProfiles = ReadSavedPath("profiles.path");
                if (String.IsNullOrEmpty(selectedProfiles)) selectedProfiles = ReadSavedPath("profile.path");
                intro.Text = "SiteBar loads automatically in the Firefox profiles selected during setup.";
                details.Text = "Firefox: " + (String.IsNullOrEmpty(firefoxExe) ? "(path not recorded)" : firefoxExe) +
                    "\r\n\r\nFirefox profile(s): " + (String.IsNullOrEmpty(selectedProfiles) ? "(path not recorded)" : selectedProfiles.Replace(Environment.NewLine, "; ")) +
                    "\r\n\r\nUse Update files to copy a newer SiteBar version. Your profile data and Firefox settings remain. Uninstall removes the SiteBar files.";
                updateButton.Enabled = HasCompleteSourceBundle(ApplicationRoot) || HasCompleteSourceBundle(sourceRoot);
                status.Text = updateButton.Enabled ? "Updates do not reinstall Firefox startup settings." : "The local SiteBar app files are missing. Run Setup from the downloaded package to restore them.";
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
                MessageBox.Show(this, "Close Firefox before installing. Save your work and close every Firefox window, then try again.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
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
                int repairedShortcuts = RepairStaleFirefoxShortcuts(ReadSavedPath("firefox.path"));
                status.Text = repairedShortcuts > 0
                    ? "Files updated. Repaired " + repairedShortcuts + " broken Firefox shortcut(s). Restart Firefox to load the updates."
                    : "Files updated. Restart Firefox to load the updated SiteBar files.";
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
                MessageBox.Show(this, "Close Firefox before uninstalling. Save your work and close every Firefox window, then try again.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            DialogResult answer = MessageBox.Show(
                this,
                "Remove SiteBar from the selected Firefox profiles? Your bookmarks, passwords, history, and other profile data will be kept.",
                "Uninstall SiteBar",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning);
            if (answer != DialogResult.Yes) return;
            firefoxPathBeforeUninstall = ReadSavedPath("firefox.path");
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
                int repairedShortcuts = RepairStaleFirefoxShortcuts(ReadSavedPath("firefox.path"));
                RefreshInstalledState();
                status.Text = repairedShortcuts > 0
                    ? "Installation complete. Repaired " + repairedShortcuts + " broken Firefox shortcut(s)."
                    : "Installation complete. SiteBar loads in the selected Firefox profile(s).";
            }
            else
            {
                RemoveShortcuts();
                RefreshInstalledState();
                bool restoredFirefoxShortcut = EnsureDesktopFirefoxShortcut(firefoxPathBeforeUninstall);
                status.Text = restoredFirefoxShortcut
                    ? "SiteBar was removed. The Firefox desktop shortcut was restored; profile data was kept."
                    : "SiteBar was removed. The Firefox desktop shortcut remains unchanged; profile data was kept.";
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
            File.Exists(Path.Combine(root, "src", "chrome", "sitebar.uc.js")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "modules", "core.js")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "modules", "cards.js")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "modules", "toolbar.js")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "modules", "notifications.js")) &&
            File.Exists(Path.Combine(root, "src", "chrome", "modules", "card-editor.js"));
    }
}
