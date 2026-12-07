namespace Segra.Backend.Recorder
{
    internal class OBSWindow : Form
    {
        private static OBSWindow? _instance;

        // Completed once the native window exists, so OBS can attach a swap chain to it.
        public static readonly TaskCompletionSource<nint> HandleReady = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public OBSWindow()
        {
            _instance = this;
            ShowInTaskbar = false;
            FormBorderStyle = FormBorderStyle.None;
            Opacity = 0;

            Task.Run(() => OBSService.InitializeAsync());
        }

        public static void ShowRecordingStarted(string gameName, int? processId)
        {
            var window = Volatile.Read(ref _instance);
            if (window == null || window.IsDisposed || !window.IsHandleCreated)
                return;

            try
            {
                if (window.InvokeRequired)
                    window.BeginInvoke(new Action(() => RecordingToastWindow.Show(gameName, processId)));
                else
                    RecordingToastWindow.Show(gameName, processId);
            }
            catch (InvalidOperationException)
            {
                // The OBS message pump can be shutting down while recording teardown runs.
            }
        }

        public static void ShowLiveStreamStarted(int destinationCount)
        {
            var window = Volatile.Read(ref _instance);
            if (window == null || window.IsDisposed || !window.IsHandleCreated)
                return;

            try
            {
                if (window.InvokeRequired)
                    window.BeginInvoke(new Action(() => RecordingToastWindow.ShowLiveStreamStarted(destinationCount)));
                else
                    RecordingToastWindow.ShowLiveStreamStarted(destinationCount);
            }
            catch (InvalidOperationException)
            {
                // The OBS message pump can be shutting down while a stream starts.
            }
        }

        public static void HideRecordingNotification()
        {
            var window = Volatile.Read(ref _instance);
            if (window == null || window.IsDisposed || !window.IsHandleCreated)
                return;

            try
            {
                if (window.InvokeRequired)
                    window.BeginInvoke(new Action(RecordingToastWindow.CloseToast));
                else
                    RecordingToastWindow.CloseToast();
            }
            catch (InvalidOperationException)
            {
                // The OBS message pump can be shutting down while recording teardown runs.
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            HandleReady.TrySetResult(Handle);
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            Hide();
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            Volatile.Write(ref _instance, null);
            RecordingToastWindow.CloseToast();
            base.OnFormClosed(e);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x80; // WS_EX_TOOLWINDOW to prevent from showing in Alt+Tab
                return cp;
            }
        }
    }
}
