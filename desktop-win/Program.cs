using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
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
        if (!string.IsNullOrWhiteSpace(EmbeddedUrl) && EmbeddedUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase))
        {
            return EmbeddedUrl.Trim();
        }
        return "https://example.com";
    }
}

internal sealed class MainForm : Form
{
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill };
    private readonly string _startUrl;

    public MainForm(string startUrl)
    {
        _startUrl = startUrl;
        Text = "StudyLaunch";
        Width = 1360;
        Height = 860;
        MinimumSize = new Size(900, 620);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(245, 245, 247);

        Controls.Add(_webView);
        Load += async (_, _) => await InitWebViewAsync();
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

            _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            _webView.CoreWebView2.NewWindowRequested += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Uri))
                {
                    e.Handled = true;
                    Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
            };

            _webView.Source = new Uri(_startUrl);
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
}
