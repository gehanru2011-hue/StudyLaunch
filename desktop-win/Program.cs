using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StudyLaunchDesktop;

internal static class Program
{
    private const string EmbeddedUrl = "__STUDYLAUNCH_URL__";

    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm(ResolveUrl()));
    }

    private static string ResolveUrl()
    {
        if (!string.IsNullOrWhiteSpace(EmbeddedUrl) &&
            EmbeddedUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase))
        {
            return EmbeddedUrl.Trim();
        }
        return "https://example.com";
    }
}

internal static class NativeWin32
{
    [DllImport("user32.dll")]
    internal static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    internal static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    internal static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    internal static (string ProcessName, string WindowTitle) GetActiveWindowInfo()
    {
        try
        {
            var hwnd = GetForegroundWindow();
            if (hwnd == IntPtr.Zero) return ("", "");
            var sb = new StringBuilder(256);
            GetWindowText(hwnd, sb, sb.Capacity);
            GetWindowThreadProcessId(hwnd, out var pid);
            string procName = "";
            if (pid > 0)
            {
                try
                {
                    using var proc = Process.GetProcessById((int)pid);
                    procName = proc.ProcessName;
                }
                catch { }
            }
            return (procName, sb.ToString());
        }
        catch
        {
            return ("", "");
        }
    }

    internal static string? CaptureCompressedScreenBase64()
    {
        try
        {
            var bounds = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1280, 720);
            using var raw = new Bitmap(bounds.Width, bounds.Height);
            using (var g = Graphics.FromImage(raw))
            {
                g.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size);
            }
            int targetW = Math.Min(960, bounds.Width);
            int targetH = Math.Max(1, (int)(bounds.Height * (targetW / (double)bounds.Width)));
            using var resized = new Bitmap(raw, new Size(targetW, targetH));
            using var ms = new MemoryStream();
            var encoder = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg");
            if (encoder != null)
            {
                var encParams = new EncoderParameters(1);
                encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 65L);
                resized.Save(ms, encoder, encParams);
            }
            else
            {
                resized.Save(ms, ImageFormat.Jpeg);
            }
            return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch
        {
            return null;
        }
    }
}

internal sealed class MainForm : Form
{
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill };
    private readonly string _startUrl;
    private readonly NotifyIcon _trayIcon;
    private readonly System.Windows.Forms.Timer _focusTimer;
    private bool _allowRealClose;
    private string _lastActiveProc = "";
    private bool _nativeProctorEnabled;

    public MainForm(string startUrl)
    {
        _startUrl = startUrl;
        var arch = Environment.Is64BitProcess ? "x64" : "x86 (Win32)";
        Text = $"StudyLaunch Desktop ({arch})";
        Width = 1360;
        Height = 860;
        MinimumSize = new Size(900, 620);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(245, 245, 247);

        Controls.Add(_webView);

        // System Tray (NotifyIcon) for background focus tracking & quick restore
        var trayMenu = new ContextMenuStrip();
        trayMenu.Items.Add("打开 StudyLaunch 主窗口", null, (_, _) => RestoreWindow());
        trayMenu.Items.Add("刷新页面", null, (_, _) => _webView.CoreWebView2?.Reload());
        var autoStartItem = new ToolStripMenuItem("开机自动启动") { Checked = IsAutoStartEnabled() };
        autoStartItem.Click += (_, _) =>
        {
            bool next = !autoStartItem.Checked;
            SetAutoStart(next);
            autoStartItem.Checked = next;
        };
        trayMenu.Items.Add(autoStartItem);
        trayMenu.Items.Add(new ToolStripSeparator());
        trayMenu.Items.Add("彻底退出 StudyLaunch", null, (_, _) =>
        {
            _allowRealClose = true;
            Close();
        });

        _trayIcon = new NotifyIcon
        {
            Text = "StudyLaunch 桌面学习端",
            Icon = SystemIcons.Application,
            ContextMenuStrip = trayMenu,
            Visible = true,
        };
        _trayIcon.DoubleClick += (_, _) => RestoreWindow();

        // Win32 Active-Window Focus Monitor (every 3 seconds)
        _focusTimer = new System.Windows.Forms.Timer { Interval = 3000 };
        _focusTimer.Tick += (_, _) => PollForegroundWindow();

        Load += async (_, _) => await InitWebViewAsync();
        FormClosing += OnMainFormClosing;
    }

    private void RestoreWindow()
    {
        Show();
        WindowState = FormWindowState.Normal;
        Activate();
    }

    private void OnMainFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (!_allowRealClose && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            _trayIcon.ShowBalloonTip(
                2500,
                "StudyLaunch 已最小化到托盘",
                "专注计时与跨端同步将继续在后台运行，双击右下角托盘图标可随时恢复。",
                ToolTipIcon.Info
            );
            return;
        }
        _focusTimer.Stop();
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
    }

    private void PollForegroundWindow()
    {
        if (_webView.CoreWebView2 == null) return;
        var (proc, title) = NativeWin32.GetActiveWindowInfo();
        if (string.IsNullOrEmpty(proc) || proc == _lastActiveProc) return;
        _lastActiveProc = proc;

        bool isSelf = string.Equals(proc, "StudyLaunch", StringComparison.OrdinalIgnoreCase);
        var payload = new
        {
            type = "native_active_window",
            process = proc,
            title,
            isSelf,
            timestamp = DateTime.UtcNow.ToString("O"),
            screenshot = (!isSelf && _nativeProctorEnabled)
                ? NativeWin32.CaptureCompressedScreenBase64()
                : null,
        };
        try
        {
            _webView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(payload));
        }
        catch { }
    }

    private static bool IsOAuthUrl(string uri)
    {
        return uri.Contains("accounts.google.com", StringComparison.OrdinalIgnoreCase) ||
               uri.Contains("auth.openai.com", StringComparison.OrdinalIgnoreCase) ||
               uri.Contains("openrouter.ai/auth", StringComparison.OrdinalIgnoreCase);
    }

    private async System.Threading.Tasks.Task InitWebViewAsync()
    {
        try
        {
            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "StudyLaunch",
                "WebView2"
            );
            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            var core = _webView.CoreWebView2;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = true;

            // Expose native bridge metadata to the web app
            var arch = Environment.Is64BitProcess ? "win-x64" : "win-x86";
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                $"window.__STUDYLAUNCH_DESKTOP__ = {{ platform: 'windows', arch: '{arch}', version: '1.1.0' }};"
            );

            core.WebMessageReceived += (_, e) =>
            {
                try
                {
                    using var doc = JsonDocument.Parse(e.WebMessageAsJson);
                    var msgType = doc.RootElement.TryGetProperty("type", out var t) ? t.GetString() : null;
                    if (msgType == "set_native_proctor" &&
                        doc.RootElement.TryGetProperty("enabled", out var en))
                    {
                        _nativeProctorEnabled = en.GetBoolean();
                    }
                    else if (msgType == "native_notify")
                    {
                        var title = doc.RootElement.TryGetProperty("title", out var tt) ? tt.GetString() : "StudyLaunch";
                        var body = doc.RootElement.TryGetProperty("body", out var bd) ? bd.GetString() : "";
                        _trayIcon.ShowBalloonTip(3000, title ?? "StudyLaunch", body ?? "", ToolTipIcon.Info);
                    }
                }
                catch { }
            };

            core.NewWindowRequested += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Uri))
                {
                    e.Handled = true;
                    Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
            };

            core.NavigationStarting += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Uri) && IsOAuthUrl(e.Uri))
                {
                    e.Cancel = true;
                    Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
            };

            core.NavigationCompleted += (_, e) =>
            {
                if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                {
                    var offlineHtml = $@"
<!doctype html>
<html lang='zh-CN'>
<head><meta charset='utf-8'><title>StudyLaunch 离线提示</title>
<style>
  body {{ font-family: 'Microsoft YaHei', system-ui, sans-serif; background: #F5F5F7; color: #1D1D1F;
         display:flex; align-items:center; justify-content:center; height:100vh; margin:0; }}
  .card {{ background:#fff; padding:32px; border-radius:20px; max-width:420px; text-align:center;
           box-shadow:0 12px 32px rgba(0,0,0,.08); }}
  button {{ margin-top:16px; background:#0071E3; color:#fff; border:0; padding:10px 22px;
            border-radius:999px; font-size:14px; font-weight:600; cursor:pointer; }}
</style></head>
<body>
  <div class='card'>
    <h2>暂时无法连接到 StudyLaunch 云端</h2>
    <p style='color:#6E6E73;font-size:13px'>请检查网络连接后点击重试（错误码：{e.WebErrorStatus}）。</p>
    <button onclick=""location.href='{_startUrl}'"">重新连接</button>
  </div>
</body></html>";
                    core.NavigateToString(offlineHtml);
                }
            };

            _webView.Source = new Uri(_startUrl);
            _focusTimer.Start();
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"初始化 WebView2 失败，请确认系统已安装 Microsoft Edge WebView2 运行时：\n{ex.Message}",
                "StudyLaunch",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }

    private static bool IsAutoStartEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", false);
            return key?.GetValue("StudyLaunch") != null;
        }
        catch { return false; }
    }

    private static void SetAutoStart(bool enable)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", true);
            if (key == null) return;
            if (enable)
            {
                var exePath = Environment.ProcessPath;
                if (!string.IsNullOrEmpty(exePath))
                {
                    key.SetValue("StudyLaunch", $"\"{exePath}\"");
                }
            }
            else
            {
                key.DeleteValue("StudyLaunch", false);
            }
        }
        catch { }
    }
}
