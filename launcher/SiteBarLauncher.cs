using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class SiteBarLauncher
{
    [STAThread]
    private static void Main()
    {
        string launcherDir = AppDomain.CurrentDomain.BaseDirectory;
        string projectDir = Path.GetFullPath(Path.Combine(launcherDir, ".."));
        string firefoxDir = Path.Combine(projectDir, "runtime", "firefox");
        string profileDir = Path.Combine(projectDir, "runtime", "profile");
        string sourceChromeDir = Path.Combine(projectDir, "src", "chrome");
        string profileChromeDir = Path.Combine(profileDir, "chrome");
        string firefoxExe = Path.Combine(firefoxDir, "firefox.exe");

        if (!File.Exists(firefoxExe) || !Directory.Exists(profileDir) ||
            !File.Exists(Path.Combine(sourceChromeDir, "sitebar.uc.js")) ||
            !File.Exists(Path.Combine(sourceChromeDir, "locales", "sitebar-locales.js")) ||
            !Directory.Exists(Path.Combine(sourceChromeDir, "icons")))
        {
            MessageBox.Show("Nie znaleziono lokalnej kopii Firefoksa, źródeł SiteBar lub profilu.", "SiteBar", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        try
        {
            Directory.CreateDirectory(profileChromeDir);
            File.Copy(
                Path.Combine(sourceChromeDir, "sitebar.uc.js"),
                Path.Combine(profileChromeDir, "sitebar.uc.js"),
                true);
            string sourceLocalesDir = Path.Combine(sourceChromeDir, "locales");
            string profileLocalesDir = Path.Combine(profileChromeDir, "locales");
            Directory.CreateDirectory(profileLocalesDir);
            File.Copy(
                Path.Combine(sourceLocalesDir, "sitebar-locales.js"),
                Path.Combine(profileLocalesDir, "sitebar-locales.js"),
                true);
            string sourceIconsDir = Path.Combine(sourceChromeDir, "icons");
            string profileIconsDir = Path.Combine(profileChromeDir, "icons");
            Directory.CreateDirectory(profileIconsDir);
            foreach (string sourceIcon in Directory.GetFiles(sourceIconsDir, "*.svg"))
            {
                File.Copy(
                    sourceIcon,
                    Path.Combine(profileIconsDir, Path.GetFileName(sourceIcon)),
                    true);
            }
            EnsureEnglishInterface(profileDir);
        }
        catch (Exception error)
        {
            MessageBox.Show("Nie udało się przygotować profilu SiteBar.\n\n" + error.Message, "SiteBar", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        var start = new ProcessStartInfo
        {
            FileName = firefoxExe,
            WorkingDirectory = firefoxDir,
            Arguments = "-new-instance -no-remote -profile \"" + profileDir + "\" -new-window about:blank",
            UseShellExecute = false,
            CreateNoWindow = false,
            WindowStyle = ProcessWindowStyle.Normal
        };

        try
        {
            Process.Start(start);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Nie udało się uruchomić SiteBar", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void EnsureEnglishInterface(string profileDir)
    {
        const string beginMarker = "// BEGIN SITEBAR MANAGED LOCALE";
        const string endMarker = "// END SITEBAR MANAGED LOCALE";
        string userJsPath = Path.Combine(profileDir, "user.js");
        string userJs = File.Exists(userJsPath) ? File.ReadAllText(userJsPath) : "";
        string managedBlock = beginMarker + Environment.NewLine +
            "user_pref(\"intl.locale.requested\", \"en-US\");" + Environment.NewLine +
            endMarker;
        int beginIndex = userJs.IndexOf(beginMarker, StringComparison.Ordinal);
        int endIndex = beginIndex >= 0
            ? userJs.IndexOf(endMarker, beginIndex + beginMarker.Length, StringComparison.Ordinal)
            : -1;

        if (beginIndex >= 0 && endIndex >= 0)
        {
            endIndex += endMarker.Length;
            userJs = userJs.Substring(0, beginIndex) + managedBlock + userJs.Substring(endIndex);
        }
        else
        {
            if (userJs.Length > 0 && !userJs.EndsWith("\n", StringComparison.Ordinal))
            {
                userJs += Environment.NewLine;
            }
            userJs += managedBlock + Environment.NewLine;
        }

        File.WriteAllText(userJsPath, userJs, new UTF8Encoding(false));
    }
}
