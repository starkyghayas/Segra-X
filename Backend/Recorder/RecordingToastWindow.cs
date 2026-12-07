#if WINDOWS
using System.Drawing;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Segra.Backend.Recorder
{
    /// <summary>
    /// Small, one-shot recording toast. It is a separate top-level window and uses the Windows
    /// capture exclusion API so it is visible to the user but not included in display recordings.
    /// </summary>
    internal sealed partial class RecordingToastWindow : Form
    {
        private const uint WdaExcludeFromCapture = 0x00000011;
        private const int ToastDurationMs = 3500;

        [LibraryImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static partial bool SetWindowDisplayAffinity(nint hWnd, uint affinity);

        private static RecordingToastWindow? _current;
        private readonly System.Windows.Forms.Timer _dismissTimer;
        private string _title = "Recording started";
        private string _detail = "";
        private bool _captureExcluded;

        private RecordingToastWindow()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Size = new Size(330, 76);
            BackColor = Color.FromArgb(24, 29, 38);
            TopMost = true;
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
            _dismissTimer = new System.Windows.Forms.Timer { Interval = ToastDurationMs };
            _dismissTimer.Tick += (_, _) =>
            {
                _dismissTimer.Stop();
                Hide();
            };
        }

        protected override bool ShowWithoutActivation => true;

        protected override CreateParams CreateParams
        {
            get
            {
                var parameters = base.CreateParams;
                parameters.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW
                parameters.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
                return parameters;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            _captureExcluded = SetWindowDisplayAffinity(Handle, WdaExcludeFromCapture);
            if (!_captureExcluded)
                Serilog.Log.Warning("Recording notification hidden because Windows could not exclude it from screen capture (error {Error})", Marshal.GetLastWin32Error());
        }

        public static void Show(string gameName, int? processId)
        {
            bool manual = string.IsNullOrWhiteSpace(gameName)
                || string.Equals(gameName, "Manual Recording", StringComparison.OrdinalIgnoreCase);
            ShowNotification(
                manual ? "Manual recording started" : "Game recording started",
                manual ? "Your recording is now active" : gameName.Trim(),
                processId);
        }

        public static void ShowLiveStreamStarted(int destinationCount)
        {
            string destinations = destinationCount == 1 ? "1 platform is live" : $"{destinationCount} platforms are live";
            ShowNotification("Live stream started", destinations, null);
        }

        private static void ShowNotification(string title, string detail, int? processId)
        {
            _current ??= new RecordingToastWindow();
            var toast = _current;
            if (toast.IsDisposed)
            {
                _current = toast = new RecordingToastWindow();
            }

            if (!toast.IsHandleCreated)
                _ = toast.Handle;
            if (!toast._captureExcluded)
                return;

            toast._title = title;
            toast._detail = detail;
            toast.PositionForProcess(processId);
            toast.Invalidate();
            if (!toast.Visible)
                toast.Show();
            toast._dismissTimer.Stop();
            toast._dismissTimer.Start();
        }

        public static void CloseToast()
        {
            if (_current is not { IsDisposed: false } toast)
                return;

            toast._dismissTimer.Stop();
            toast.Hide();
            toast.Dispose();
            _current = null;
        }

        private void PositionForProcess(int? processId)
        {
            Screen screen = Screen.FromPoint(Cursor.Position);
            if (processId is > 0)
            {
                try
                {
                    using var process = Process.GetProcessById(processId.Value);
                    if (process.MainWindowHandle != IntPtr.Zero)
                        screen = Screen.FromHandle(process.MainWindowHandle);
                }
                catch (Exception ex)
                {
                    Serilog.Log.Debug(ex, "Could not find the game monitor for the recording notification; using the cursor monitor");
                }
            }

            var area = screen.WorkingArea;
            Location = new Point(area.Right - Width - 20, area.Top + 20);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            e.Graphics.Clear(BackColor);
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;

            using var accent = new SolidBrush(Color.FromArgb(254, 203, 0));
            e.Graphics.FillRectangle(accent, 0, 0, 4, Height);
            using var dot = new SolidBrush(Color.FromArgb(242, 72, 72));
            e.Graphics.FillEllipse(dot, 20, 21, 10, 10);
            using var titleFont = new Font("Segoe UI", 10, FontStyle.Bold, GraphicsUnit.Point);
            using var detailFont = new Font("Segoe UI", 9, FontStyle.Regular, GraphicsUnit.Point);
            using var titleBrush = new SolidBrush(Color.White);
            using var detailBrush = new SolidBrush(Color.FromArgb(188, 195, 205));
            using var detailFormat = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap };

            e.Graphics.DrawString(_title, titleFont, titleBrush, 40, 14);
            e.Graphics.DrawString(_detail, detailFont, detailBrush,
                new RectangleF(40, 39, Width - 54, 25),
                detailFormat);
        }
    }
}
#endif
