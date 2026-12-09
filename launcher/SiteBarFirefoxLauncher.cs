using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class SiteBarFirefoxLauncher
{
    [STAThread]
    private static void Main()
    {
        string projectDir = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
        string settingsDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SiteBar");
        string firefoxPathFile = Path.Combine(settingsDir, "firefox.path");
        string profilePathFile = Path.Combine(settingsDir, "profile.path");

        if (!File.Exists(firefoxPathFile) || !File.Exists(profilePathFile))
        {
            MessageBox.Show("Uruchom najpierw installer\\Install-SiteBar.ps1.", "SiteBar", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        string firefoxExe = File.ReadAllText(firefoxPathFile).Trim();
        string profileDir = File.ReadAllText(profilePathFile).Trim();
        string firefoxDir = Path.GetDirectoryName(firefoxExe);
        string sourceChromeDir = Path.Combine(projectDir, "src", "chrome");
        string profileChromeDir = Path.Combine(profileDir, "chrome");

        if (!File.Exists(firefoxExe) || !Directory.Exists(profileDir) ||
            !File.Exists(Path.Combine(firefoxDir, "mozilla.cfg")) ||
            !File.Exists(Path.Combine(firefoxDir, "defaults", "pref", "autoconfig.js")) ||
            !File.Exists(Path.Combine(sourceChromeDir, "sitebar.uc.js")) ||
            !File.Exists(Path.Combine(sourceChromeDir, "locales", "sitebar-locales.js")) ||
            !Directory.Exists(Path.Combine(sourceChromeDir, "icons")))
        {
            MessageBox.Show("Nie znaleziono instalacji Firefoksa, plików loadera, źródeł SiteBar lub profilu. Uruchom ponownie instalator.", "SiteBar", MessageBoxButtons.OK, MessageBoxIcon.Error);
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
