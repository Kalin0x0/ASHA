using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using MSTSCLib;

[assembly: AssemblyTitle("ASHA Desktop")]
[assembly: AssemblyProduct("ASHA")]
[assembly: AssemblyCompany("Naiemi Group")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace Asha
{
    /// <summary>
    /// One Windows desktop in one window, shown by the Remote Desktop control that
    /// ships with Windows. The app starts this program per desktop and hands it the
    /// local end of an ASHA tunnel; the program never learns an address, a token or
    /// a password. Settings arrive on stdin as key=value lines, closed by an empty
    /// one. After that stdin stays open: "focus" brings the window to the front,
    /// "over" says that the desktop itself is gone, and the end of the stream means
    /// the app is gone, so this window goes too. Events leave on stdout, one per line.
    /// </summary>
    internal static class Program
    {
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern void SetCurrentProcessExplicitAppUserModelID(string id);

        [STAThread]
        private static int Main()
        {
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            Settings settings;
            try
            {
                settings = Settings.Read(input);
            }
            catch (Exception e)
            {
                Report("failed", e.Message);
                return 2;
            }

            if (settings.AppId.Length > 0) SetCurrentProcessExplicitAppUserModelID(settings.AppId);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            using (var window = new DesktopWindow(settings))
            {
                var watcher = new Thread(delegate() { Watch(input, window); });
                watcher.IsBackground = true;
                // The handle has to exist before another thread may post to it.
                window.HandleCreated += delegate { if (!watcher.IsAlive && watcher.ThreadState != ThreadState.Stopped) watcher.Start(); };
                Application.Run(window);
            }
            return 0;
        }

        private static void Watch(TextReader input, DesktopWindow window)
        {
            string line;
            while ((line = input.ReadLine()) != null)
            {
                if (line == "focus") Post(window, window.BringForward);
                else if (line == "over") Post(window, window.EndForGood);
                else if (line == "close") break;
            }
            Post(window, window.Quit);
        }

        private static void Post(Control window, Action action)
        {
            try { window.BeginInvoke(action); }
            catch (InvalidOperationException) { /* already closed */ }
        }

        internal static void Report(string name, string detail)
        {
            var text = detail == null ? name : name + " " + detail.Replace("\r", " ").Replace("\n", " ");
            var bytes = new UTF8Encoding(false).GetBytes(text + "\n");
            try
            {
                var stdout = Console.OpenStandardOutput();
                stdout.Write(bytes, 0, bytes.Length);
                stdout.Flush();
            }
            catch (IOException) { /* nobody listens any more */ }
        }
    }

    internal sealed class Settings
    {
        private readonly Dictionary<string, string> values = new Dictionary<string, string>(StringComparer.Ordinal);

        public static Settings Read(TextReader input)
        {
            var s = new Settings();
            string line;
            while ((line = input.ReadLine()) != null && line.Length > 0)
            {
                var at = line.IndexOf('=');
                if (at > 0) s.values[line.Substring(0, at)] = line.Substring(at + 1);
            }
            if (s.Port < 1 || s.Port > 65535) throw new ArgumentException("port is missing");
            return s;
        }

        public string Text(string key, string fallback)
        {
            string v;
            return values.TryGetValue(key, out v) && v.Length > 0 ? v : fallback;
        }

        private bool On(string key) { return Text(key, "0") == "1"; }

        private int Number(string key, int fallback)
        {
            int n;
            return int.TryParse(Text(key, ""), out n) ? n : fallback;
        }

        public int Port { get { return Number("port", 0); } }
        public string AppId { get { return Text("appId", ""); } }
        public string Host { get { return Text("host", "127.0.0.1"); } }
        public string Title { get { return Text("title", "ASHA"); } }
        public string User { get { return Text("user", ""); } }
        public bool Fullscreen { get { return On("fullscreen") || Multimon; } }
        public bool Multimon { get { return On("multimon"); } }
        /// <summary>A point on every screen to fill, as "x,y;x,y". Without any, all screens are filled.</summary>
        public List<Point> Screens
        {
            get
            {
                var points = new List<Point>();
                foreach (var pair in Text("screens", "").Split(';'))
                {
                    var xy = pair.Split(',');
                    int x, y;
                    if (xy.Length == 2 && int.TryParse(xy[0], out x) && int.TryParse(xy[1], out y)) points.Add(new Point(x, y));
                }
                return points;
            }
        }
        public bool Clipboard { get { return On("clipboard"); } }
        public bool Drives { get { return On("drives"); } }
        public bool Printers { get { return On("printers"); } }
        public bool Smartcards { get { return On("smartcards"); } }
        public bool Microphone { get { return On("microphone"); } }
        public bool SystemKeys { get { return On("systemKeys"); } }
        public bool Nla { get { return On("nla"); } }
        public bool RightToLeft { get { return On("rtl"); } }
        public int Width { get { return Math.Max(640, Number("width", 1280)); } }
        public int Height { get { return Math.Max(480, Number("height", 800)); } }
    }

    /// <summary>Hosts the control by CLSID, without a generated wrapper assembly.</summary>
    internal sealed class RdpControl : AxHost
    {
        // MsRdpClient10NotSafeForScripting (Windows 10 and later), then 9 (Windows 8.1).
        private static readonly string[] Versions =
        {
            "a0c63c30-f08d-4ab4-907c-34905d770c7d",
            "8b918b82-7985-4c24-89df-c33ad2bbfbcd",
        };

        private RdpControl(string clsid) : base(clsid) { }

        public static RdpControl Create()
        {
            foreach (var clsid in Versions)
            {
                using (var key = Registry.ClassesRoot.OpenSubKey("CLSID\\{" + clsid + "}"))
                {
                    if (key != null) return new RdpControl(clsid);
                }
            }
            throw new NotSupportedException("This version of Windows has no Remote Desktop control.");
        }

        public IMsRdpClient9 Client { get { return (IMsRdpClient9)GetOcx(); } }
        public object Raw { get { return GetOcx(); } }
    }

    /// <summary>The screens one desktop is spread over.</summary>
    internal sealed class Spread
    {
        // Null while every screen is used, however many there are.
        private HashSet<string> names;

        public Spread(List<Point> points)
        {
            var found = new HashSet<string>();
            var all = Screen.AllScreens;
            foreach (var screen in all)
            {
                foreach (var p in points) if (screen.Bounds.Contains(p)) found.Add(screen.DeviceName);
            }
            // None of them is connected any more: better every screen than none.
            names = found.Count == 0 || found.Count == all.Length ? null : found;
        }

        public bool Everything { get { return names == null; } }

        public void TakeEverything() { names = null; }

        /// <summary>Those that are connected right now, the main one first: it becomes the desktop's main one.</summary>
        public List<Screen> Screens
        {
            get
            {
                var list = new List<Screen>();
                foreach (var screen in Screen.AllScreens)
                {
                    if (names != null && !names.Contains(screen.DeviceName)) continue;
                    if (screen.Primary) list.Insert(0, screen); else list.Add(screen);
                }
                return list;
            }
        }

        /// <summary>One of the chosen screens has been unplugged.</summary>
        public bool Incomplete { get { return names != null && Screens.Count < names.Count; } }

        /// <summary>How the control names the screens: by their place in Windows' list of display devices.</summary>
        public static string Numbers(List<Screen> screens)
        {
            var places = new Dictionary<string, uint>();
            var d = new DisplayDevice();
            d.Size = Marshal.SizeOf(d);
            for (uint i = 0; EnumDisplayDevices(null, i, ref d, 0); i++) places[d.Name] = i;
            var numbers = new List<string>();
            foreach (var screen in screens)
            {
                uint place;
                if (places.TryGetValue(screen.DeviceName, out place)) numbers.Add(place.ToString());
            }
            return string.Join(",", numbers.ToArray());
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct DisplayDevice
        {
            public int Size;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Text;
            public int Flags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Id;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Key;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool EnumDisplayDevices(string device, uint number, ref DisplayDevice found, uint flags);
    }

    internal sealed class DesktopWindow : Form
    {
        internal static readonly Color Ground = Color.FromArgb(0x16, 0x0f, 0x24);
        internal static readonly Color Raised = Color.FromArgb(0x21, 0x18, 0x33);
        internal static readonly Color Hover = Color.FromArgb(0x2e, 0x22, 0x46);
        internal static readonly Color Chosen = Color.FromArgb(0x3b, 0x26, 0x66);
        internal static readonly Color Line = Color.FromArgb(0x7d, 0x6f, 0x97);
        internal static readonly Color Ink = Color.FromArgb(0xfa, 0xf6, 0xef);
        internal static readonly Color Quiet = Color.FromArgb(0xb9, 0xae, 0xcc);
        internal static readonly Color Accent = Color.FromArgb(0x6d, 0x35, 0xd9);
        internal static readonly Color Bright = Color.FromArgb(0xb7, 0x94, 0xff);
        internal static readonly Color Warning = Color.FromArgb(0xff, 0xa8, 0xa8);

        // In the menu of the window. Windows keeps the last four bits for itself.
        private const int ScreensCommand = 0x0100;

        private readonly Settings settings;
        // Null for a single screen, which is always the one the window is on.
        private Spread spread;
        private readonly BarButton barButton;
        private ScreenPicker picker;
        private readonly System.Windows.Forms.Timer resizeTimer = new System.Windows.Forms.Timer();
        private readonly System.Windows.Forms.Timer retryTimer = new System.Windows.Forms.Timer();
        private readonly TableLayoutPanel notice = new TableLayoutPanel();
        private readonly Label headline = new Label();
        private readonly Label detail = new Label();
        private readonly Button again = new Button();
        private readonly Button leave = new Button();
        private RdpControl rdp;
        private AxHost.ConnectionPointCookie events;
        private bool connected;
        private bool closing;
        private bool over;
        private int attempt;
        private DateTime connectedAt;
        private DateTime leftFullscreenAt;
        private bool startFullscreen;
        private bool manyScreens;
        private bool canChoose;
        private bool tooOld;
        private bool newScreens;
        private bool covering;
        private Rectangle windowBounds;
        private bool inWindow;
        private Size lastSize;

        public DesktopWindow(Settings settings)
        {
            this.settings = settings;
            startFullscreen = settings.Fullscreen;
            Text = settings.Title;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Ground;
            ForeColor = Ink;
            Font = new Font("Segoe UI", 10f);
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(480, 360);
            spread = settings.Multimon ? new Spread(settings.Screens) : null;
            // On one of the chosen screens, or wherever the person is looking.
            var area = (spread == null || spread.Everything ? Screen.FromPoint(Cursor.Position) : spread.Screens[0]).WorkingArea;
            Location = area.Location;
            ClientSize = new Size(Math.Min(settings.Width, area.Width - 40), Math.Min(settings.Height, area.Height - 80));
            Location = MiddleOf(area, Size);
            if (spread != null && !spread.Everything && spread.Screens.Count < 2) spread = null;

            BuildNotice();
            barButton = new BarButton(settings.Text("text.screens", "Monitors"), CanPick, TogglePicker);
            barButton.Owner = this;
            resizeTimer.Interval = 350;
            resizeTimer.Tick += delegate { resizeTimer.Stop(); FollowWindowSize(); };
            retryTimer.Tick += delegate { Connect(); };
            SystemEvents.DisplaySettingsChanged += OnScreensChanged;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                SystemEvents.DisplaySettingsChanged -= OnScreensChanged;
                barButton.Dispose();
            }
            base.Dispose(disposing);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // A light caption above a dark desktop looks like a mistake. Older
            // versions of Windows do not know the attribute and ignore it.
            var on = 1;
            DwmSetWindowAttribute(Handle, 20, ref on, sizeof(int));
            // The bar is out of reach for the keyboard, the menu of the window is not.
            var menu = GetSystemMenu(Handle, false);
            AppendMenu(menu, 0x800, IntPtr.Zero, null);
            AppendMenu(menu, 0, (IntPtr)ScreensCommand, settings.Text("text.screens", "Monitors") + "…");
        }

        /// <summary>Maximizing fills the screen, as in Windows' own Remote Desktop.</summary>
        protected override void WndProc(ref Message m)
        {
            const int WM_SYSCOMMAND = 0x0112, SC_MAXIMIZE = 0xF030, WM_DPICHANGED = 0x02E0, WM_INITMENU = 0x0116;
            // Across screens with different scaling there is no one size to change to.
            if (covering && m.Msg == WM_DPICHANGED) return;
            var command = m.Msg == WM_SYSCOMMAND ? (int)m.WParam.ToInt64() & 0xFFF0 : 0;
            if (m.Msg == WM_INITMENU) EnableMenuItem(m.WParam, ScreensCommand, CanPick() ? 0u : 1u);
            if (command == ScreensCommand)
            {
                TogglePicker();
                return;
            }
            if (connected && command == SC_MAXIMIZE)
            {
                try
                {
                    rdp.Client.FullScreen = true;
                    return;
                }
                catch (COMException) { /* then an ordinary large window */ }
            }
            base.WndProc(ref m);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            Connect();
        }

        protected override void OnResizeEnd(EventArgs e) { base.OnResizeEnd(e); FollowSoon(); }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            FollowSoon();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Closing the window leaves the programs on the desktop running, which
            // is what a person closing it expects from ASHA.
            if (connected && !closing)
            {
                closing = true;
                try
                {
                    if (rdp.Client.RequestClose() == ControlCloseStatus.controlCloseWaitForEvents)
                    {
                        e.Cancel = true;
                        return;
                    }
                }
                catch (COMException) { /* nothing left to say goodbye to */ }
            }
            Program.Report("closed", null);
            base.OnFormClosing(e);
        }

        public void BringForward()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            if (rdp != null && connected) rdp.Focus();
        }

        public void Quit()
        {
            closing = true;
            Close();
        }

        /// <summary>The desktop was ended elsewhere, so there is nothing to connect to again.</summary>
        public void EndForGood()
        {
            over = true;
            retryTimer.Stop();
            if (!connected) ShowNotice(settings.Text("text.over", "This desktop is no longer running."), "", false, true);
            else
            {
                try { rdp.Client.Disconnect(); }
                catch (COMException) { /* on its way out already */ }
            }
        }

        // ── Connection ─────────────────────────────────────────────────────────

        private void Connect()
        {
            retryTimer.Stop();
            // While it retries on its own, the notice stays as it is instead of flickering.
            if (attempt == 0) ShowNotice(settings.Text("text.connecting", "Connecting…"), "", false, false);
            DropControl();
            try
            {
                rdp = RdpControl.Create();
                ((System.ComponentModel.ISupportInitialize)rdp).BeginInit();
                // Never hidden, only covered by the notice: a hidden control is left out
                // of the layout and would show the desktop in a corner of the window.
                rdp.Dock = DockStyle.Fill;
                rdp.Bounds = ClientRectangle;
                Controls.Add(rdp);
                notice.BringToFront();
                ((System.ComponentModel.ISupportInitialize)rdp).EndInit();
                rdp.CreateControl();
                events = new AxHost.ConnectionPointCookie(rdp.Raw, new Sink(this), typeof(IMsTscAxEvents));
                Configure(rdp.Client);
                rdp.Client.Connect();
            }
            catch (Exception e)
            {
                Program.Report("failed", e.Message);
                ShowNotice(settings.Text("text.failed", "The desktop could not be opened."), e.Message, true, true);
            }
        }

        private void Configure(IMsRdpClient9 c)
        {
            c.Server = settings.Host;
            var user = settings.User;
            var slash = user.IndexOf('\\');
            if (slash > 0) c.Domain = user.Substring(0, slash);
            if (user.Length > 0) c.UserName = user.Substring(slash + 1);
            c.ColorDepth = 32;
            c.FullScreenTitle = settings.Title;

            inWindow = !startFullscreen;
            newScreens = false;
            var x = rdp.Raw as IMsRdpExtendedSettings;
            // Told from the start, even for one screen: only then can it be changed later on.
            var many = Screen.AllScreens.Length > 1;
            canChoose = many && x != null && TrySet(x, "SelectedMonitors", Spread.Numbers(ToFill()));
            tooOld = many && !canChoose;
            // Without the choice the control spreads the desktop over every screen.
            if (!canChoose && spread != null) spread.TakeEverything();
            manyScreens = canChoose || (startFullscreen && ToFill().Count > 1);
            var size = startFullscreen ? Screen.FromControl(this).Bounds.Size : ClientSize;
            c.DesktopWidth = size.Width & ~1;
            c.DesktopHeight = size.Height;
            lastSize = size;

            var a = c.AdvancedSettings9;
            a.RDPPort = settings.Port;
            // The tunnel ends on this computer, so the certificate can never carry
            // the name that was dialled. Who is at the other end was settled by the
            // tunnel's own TLS connection to ASHA.
            a.AuthenticationLevel = 0;
            // Without it, at this authentication level, the control offers no encryption
            // at all: only for hosts that are set up for plain RDP.
            a.EnableCredSspSupport = settings.Nla;
            a.NegotiateSecurityLayer = true;
            a.RedirectClipboard = settings.Clipboard;
            a.RedirectDrives = settings.Drives;
            a.RedirectPrinters = settings.Printers;
            a.RedirectSmartCards = settings.Smartcards;
            a.RedirectPorts = false;
            a.AudioRedirectionMode = 0;
            a.AudioCaptureRedirectionMode = settings.Microphone;
            a.EnableAutoReconnect = true;
            a.MaxReconnectAttempts = 20;
            a.keepAliveInterval = 60000;
            a.BandwidthDetection = true;
            a.NetworkConnectionType = 7; // measure the link instead of assuming one
            a.PerformanceFlags = 0x80 | 0x100; // font smoothing, desktop composition
            a.BitmapPersistence = 1;
            a.DisplayConnectionBar = true;
            a.PinConnectionBar = false;
            a.ConnectionBarShowRestoreButton = true;
            a.ConnectionBarShowMinimizeButton = true;
            // On its own the control fills one screen only, however many the desktop has.
            a.ContainerHandledFullScreen = manyScreens ? 1 : 0;
            a.GrabFocusOnConnect = attempt == 0;
            a.SmartSizing = false;

            // 2: only while the desktop fills the screen, like the app itself does it.
            c.SecuredSettings3.KeyboardHookMode = settings.SystemKeys ? 2 : 0;

            var n = rdp.Raw as IMsRdpClientNonScriptable5;
            if (n != null)
            {
                n.PromptForCredentials = false;
                n.AllowPromptingForCredentials = true;
                n.AllowCredentialSaving = true;
                n.ShowRedirectionWarningDialog = false;
                n.WarnAboutSendingCredentials = false;
                n.WarnAboutClipboardRedirection = false;
                n.WarnAboutPrinterRedirection = false;
                n.RedirectDynamicDrives = settings.Drives;
                n.UseMultimon = manyScreens;
                // Otherwise the bar shows the address, and that is this computer.
                n.ConnectionBarText = settings.Title;
            }

            uint desktop, device;
            Scale(out desktop, out device);
            if (x != null)
            {
                TrySet(x, "DesktopScaleFactor", desktop);
                TrySet(x, "DeviceScaleFactor", device);
            }
            // Over several screens it takes the whole window along, see OnConnected.
            c.FullScreen = startFullscreen && !manyScreens;
        }

        private static bool TrySet(IMsRdpExtendedSettings x, string name, object value)
        {
            try { x.set_Property(name, ref value); return true; }
            catch (COMException) { return false; /* unknown to this version of the control */ }
            catch (ArgumentException) { return false; }
        }

        /// <summary>Text on the desktop follows the scaling of the screen it is shown on.</summary>
        private void Scale(out uint desktop, out uint device)
        {
            uint percent;
            using (var g = CreateGraphics()) percent = (uint)Math.Round(g.DpiX / 96f * 100f);
            desktop = Math.Max(100u, Math.Min(500u, percent));
            device = percent >= 180 ? 180u : percent >= 140 ? 140u : 100u;
        }

        private void FollowSoon()
        {
            if (!connected || WindowState == FormWindowState.Minimized) return;
            resizeTimer.Stop();
            resizeTimer.Start();
        }

        /// <summary>
        /// Give the desktop the size of the window or the screen it fills, so nothing is
        /// scaled and nothing has to be scrolled. A host too old for that gets its
        /// picture stretched.
        /// </summary>
        private void FollowWindowSize()
        {
            if (!connected || rdp == null) return;
            var filled = rdp.Client.FullScreen;
            if (covering)
            {
                // It starts out on its screens, and has to be told again after it was in a
                // window or got other ones.
                if (lastSize != Size.Empty) return;
                try
                {
                    rdp.Client.SyncSessionDisplaySettings();
                    lastSize = Size;
                }
                catch (COMException)
                {
                    if (newScreens) ConnectFilled();
                    else rdp.Client.AdvancedSettings9.SmartSizing = true;
                }
                newScreens = false;
                return;
            }
            var size = filled ? Screen.FromControl(this).Bounds.Size : ClientSize;
            if (size == lastSize || size.Width < 200 || size.Height < 200) return;
            uint desktop, device;
            Scale(out desktop, out device);
            try
            {
                rdp.Client.UpdateSessionDisplaySettings(
                    (uint)(size.Width & ~1), (uint)size.Height, (uint)(size.Width & ~1), (uint)size.Height, 0, desktop, device);
                lastSize = size;
            }
            catch (COMException)
            {
                rdp.Client.AdvancedSettings9.SmartSizing = true;
            }
        }

        // ── One window over several screens ─────────────────────────────────────

        private List<Screen> ToFill()
        {
            var screens = spread == null ? null : spread.Screens;
            return screens != null && screens.Count > 1 ? screens : new List<Screen> { Screen.FromControl(this) };
        }

        private void Cover()
        {
            if (!covering) windowBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            covering = true;
            var screens = ToFill();
            if (canChoose) TrySet((IMsRdpExtendedSettings)rdp.Raw, "SelectedMonitors", Spread.Numbers(screens));
            var area = screens[0].Bounds;
            foreach (var screen in screens) area = Rectangle.Union(area, screen.Bounds);

            if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = area;
            Region = null;
            // A screen that was left out can lie between the others. It stays free.
            foreach (var other in Screen.AllScreens)
            {
                if (screens.Contains(other) || !area.IntersectsWith(other.Bounds)) continue;
                var shape = new Region(Rectangle.Empty);
                foreach (var screen in screens)
                {
                    var part = screen.Bounds;
                    part.Offset(-area.X, -area.Y);
                    shape.Union(part);
                }
                Region = shape;
                break;
            }
            MarkFullscreen(true);
        }

        private void Uncover()
        {
            if (!covering) return;
            covering = false;
            MarkFullscreen(false);
            Region = null;
            FormBorderStyle = FormBorderStyle.Sizable;
            // The screen the window was on may be the one that is gone.
            var area = Screen.FromRectangle(windowBounds).WorkingArea;
            if (!area.IntersectsWith(windowBounds)) windowBounds.Location = area.Location;
            Bounds = windowBounds;
        }

        private void OnScreensChanged(object sender, EventArgs e)
        {
            if (!IsHandleCreated) return;
            BeginInvoke(new Action(delegate
            {
                if (picker != null) picker.Close();
                if (!covering || !connected) return;
                // With one of its screens gone, part of the desktop would be out of reach.
                if (spread != null && (spread.Incomplete || spread.Screens.Count < 2))
                {
                    rdp.Client.FullScreen = false;
                    return;
                }
                Cover();
                lastSize = Size.Empty;
                FollowSoon();
            }));
        }

        // ── Other screens while it runs ────────────────────────────────────────

        private bool CanPick() { return connected && !closing && !tooOld && Screen.AllScreens.Length > 1; }

        private void TogglePicker()
        {
            if (picker != null)
            {
                picker.Close();
                return;
            }
            if (!CanPick()) return;
            var filled = covering || rdp.Client.FullScreen;
            var bar = barButton.Bar;
            var anchor = filled && barButton.Visible
                ? new Point(bar.X + bar.Width / 2, bar.Bottom + 8)
                : new Point(Left + Width / 2, Top + Height / 5);
            picker = new ScreenPicker(settings, ToFill(), anchor, Fill);
            picker.FormClosed += delegate
            {
                var elsewhere = picker.LeftAlone;
                picker = null;
                if (!elsewhere) BringForward();
            };
            picker.Show(this);
        }

        /// <summary>Move the desktop to these screens and leave the connection as it is.</summary>
        private void Fill(List<Screen> screens)
        {
            if (!connected) return;
            var points = screens.ConvertAll(delegate(Screen s) { return MiddleOf(s.Bounds, Size.Empty); });
            Program.Report("screens", string.Join(";", points.ConvertAll(delegate(Point p) { return p.X + "," + p.Y; }).ToArray()));
            spread = screens.Count > 1 ? new Spread(points) : null;
            if (spread == null)
            {
                windowBounds.Size = covering ? windowBounds.Size : Size;
                windowBounds.Location = MiddleOf(screens[0].WorkingArea, windowBounds.Size);
                Bounds = covering ? screens[0].Bounds : windowBounds;
            }
            if (!canChoose)
            {
                // There was only one screen when it was opened, and that is settled for this connection.
                ConnectFilled();
                return;
            }
            newScreens = true;
            if (!covering)
            {
                rdp.Client.FullScreen = true;
                return;
            }
            Cover();
            lastSize = Size.Empty;
            FollowSoon();
        }

        private void ConnectFilled()
        {
            Uncover();
            startFullscreen = true;
            attempt = 0;
            Connect();
        }

        private static Point MiddleOf(Rectangle area, Size size)
        {
            return new Point(area.X + (area.Width - size.Width) / 2, area.Y + (area.Height - size.Height) / 2);
        }

        /// <summary>Tells the taskbar of every screen to stay behind this window.</summary>
        private void MarkFullscreen(bool on)
        {
            try
            {
                var taskbar = (ITaskbarList2)new TaskbarList();
                if (taskbar.HrInit() == 0) taskbar.MarkFullscreenWindow(Handle, on);
            }
            catch (COMException) { /* no taskbar around */ }
        }

        [ComImport, Guid("602D4995-B13A-429b-A66E-1935E44F4317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface ITaskbarList2
        {
            [PreserveSig] int HrInit();
            [PreserveSig] int AddTab(IntPtr window);
            [PreserveSig] int DeleteTab(IntPtr window);
            [PreserveSig] int ActivateTab(IntPtr window);
            [PreserveSig] int SetActiveAlt(IntPtr window);
            [PreserveSig] int MarkFullscreenWindow(IntPtr window, [MarshalAs(UnmanagedType.Bool)] bool on);
        }

        [ComImport, Guid("56FDF344-FD6D-11d0-958A-006097C9A090")]
        private class TaskbarList { }

        private void DropControl()
        {
            connected = false;
            if (events != null) { events.Disconnect(); events = null; }
            if (rdp != null)
            {
                Controls.Remove(rdp);
                rdp.Dispose();
                rdp = null;
            }
        }

        // ── What the control reports ───────────────────────────────────────────

        private void OnConnected()
        {
            connected = true;
            connectedAt = DateTime.UtcNow;
            notice.Visible = false;
            rdp.Focus();
            Program.Report("connected", null);
            if (manyScreens && !inWindow) rdp.Client.FullScreen = true;
        }

        private void OnDisconnected(int reason)
        {
            var extended = ExtendedDisconnectReasonCode.exDiscReasonNoInfo;
            var text = "";
            try
            {
                extended = rdp.Client.ExtendedDisconnectReason;
                text = rdp.Client.GetErrorDescription((uint)reason, (uint)extended);
            }
            catch (COMException) { }
            Program.Report("disconnected", reason + " " + (int)extended);

            var was = connected;
            connected = false;
            // Signed out, or closed by the person in front of it: done.
            var done = closing || extended == ExtendedDisconnectReasonCode.exDiscReasonLogoffByUser || (was && reason == 1 && !over);
            if (was && (DateTime.UtcNow - connectedAt).TotalSeconds > 10) attempt = 0;
            var retry = !over && (was || attempt > 0) && LineLost(reason);
            // The control leaves full screen before it says why.
            var filled = retry && (covering || rdp.Client.FullScreen || (DateTime.UtcNow - leftFullscreenAt).TotalSeconds < 2);
            // The control is still on the stack, so it can only be taken down later.
            BeginInvoke(new Action(delegate
            {
                Uncover();
                if (picker != null) picker.Close();
                if (done)
                {
                    closing = true;
                    Close();
                    return;
                }
                if (over)
                {
                    EndForGood();
                    return;
                }
                if (attempt == 0 || !retry) startFullscreen = filled;
                if (retry)
                {
                    retryTimer.Interval = Math.Min(15, 1 << Math.Min(attempt, 4)) * 1000;
                    attempt++;
                    ShowNotice(
                        settings.Text("text.lost", "The connection was interrupted."),
                        settings.Text("text.lostDetail", ""),
                        true, true);
                    retryTimer.Start();
                    return;
                }
                attempt = 0;
                var idle = extended == ExtendedDisconnectReasonCode.exDiscReasonAPIInitiatedLogoff
                    || extended == ExtendedDisconnectReasonCode.exDiscReasonServerIdleTimeout
                    || extended == ExtendedDisconnectReasonCode.exDiscReasonServerLogonTimeout;
                ShowNotice(
                    settings.Text("text.disconnected", "The desktop is disconnected."),
                    idle ? settings.Text("text.idle", text) : text,
                    true, true);
            }));
        }

        /// <summary>The network gave way, as opposed to somebody or something ending the connection.</summary>
        private static bool LineLost(int reason)
        {
            // Timed out, not reachable, sending failed, receiving failed, closed by the other side.
            return reason == 264 || reason == 516 || reason == 772 || reason == 1028 || reason == 2308;
        }

        private void OnEnteredFullscreen()
        {
            if (manyScreens && inWindow) lastSize = Size.Empty;
            inWindow = false;
            FollowSoon();
        }

        private void OnLeftFullscreen()
        {
            // The control restores its own window; the desktop then has to shrink
            // from the size of the screen to the size of that window.
            lastSize = Size.Empty;
            leftFullscreenAt = DateTime.UtcNow;
            inWindow = true;
            FollowSoon();
        }

        [ComVisible(true)]
        [ClassInterface(ClassInterfaceType.None)]
        private sealed class Sink : IMsTscAxEvents
        {
            private readonly DesktopWindow w;
            public Sink(DesktopWindow w) { this.w = w; }

            public void OnConnecting() { }
            public void OnConnected() { w.OnConnected(); }
            public void OnLoginComplete() { Program.Report("signed-in", null); }
            public void OnDisconnected(int discReason) { w.OnDisconnected(discReason); }
            public void OnEnterFullScreenMode() { w.OnEnteredFullscreen(); }
            public void OnLeaveFullScreenMode() { w.OnLeftFullscreen(); }
            public void OnChannelReceivedData(string chanName, string data) { }
            // Only sent while the window has to do it, so for several screens.
            public void OnRequestGoFullScreen() { w.Cover(); w.OnEnteredFullscreen(); }
            public void OnRequestLeaveFullScreen() { w.Uncover(); w.OnLeftFullscreen(); }
            public void OnFatalError(int errorCode) { Program.Report("fatal", errorCode.ToString()); }
            public void OnWarning(int warningCode) { }
            public void OnRemoteDesktopSizeChange(int width, int height) { }
            public void OnIdleTimeoutNotification() { }
            public void OnRequestContainerMinimize() { w.WindowState = FormWindowState.Minimized; }
            public void OnConfirmClose(out bool pfAllowClose) { pfAllowClose = true; w.closing = true; }
            public void OnReceivedTSPublicKey(string publicKey, out bool pfContinueLogon) { pfContinueLogon = true; }
            public void OnAutoReconnecting(int disconnectReason, int attemptCount, out AutoReconnectContinueState pArcContinueStatus)
            {
                Program.Report("reconnecting", attemptCount.ToString());
                pArcContinueStatus = w.over
                    ? AutoReconnectContinueState.autoReconnectContinueStop
                    : AutoReconnectContinueState.autoReconnectContinueAutomatic;
            }
            public void OnAuthenticationWarningDisplayed() { }
            public void OnAuthenticationWarningDismissed() { }
            public void OnRemoteProgramResult(string bstrRemoteProgram, RemoteProgramResult lError, bool vbIsExecutable) { }
            public void OnRemoteProgramDisplayed(bool vbDisplayed, uint uDisplayInformation) { }
            public void OnRemoteWindowDisplayed(bool vbDisplayed, ref _RemotableHandle hwnd, RemoteWindowDisplayedAttribute windowAttribute) { }
            public void OnLogonError(int lError) { Program.Report("logon", lError.ToString()); }
            public void OnFocusReleased(int iDirection) { }
            public void OnUserNameAcquired(string bstrUserName) { }
            public void OnMouseInputModeChanged(bool fMouseModeRelative) { }
            public void OnServiceMessageReceived(string serviceMessage) { }
            public void OnConnectionBarPullDown() { w.barButton.Follow(); }
            public void OnNetworkStatusChanged(uint qualityLevel, int bandwidth, int rtt) { }
            public void OnDevicesButtonPressed() { }
            public void OnAutoReconnected() { Program.Report("connected", null); }
            public void OnAutoReconnecting2(int disconnectReason, bool networkAvailable, int attemptCount, int maxAttemptCount)
            {
                Program.Report("reconnecting", attemptCount.ToString());
            }
        }

        // ── Shown instead of the desktop while there is none ───────────────────

        private void BuildNotice()
        {
            headline.AutoSize = true;
            headline.Font = new Font("Segoe UI Semibold", 15f);
            headline.Anchor = AnchorStyles.None;
            headline.TextAlign = ContentAlignment.MiddleCenter;
            detail.AutoSize = true;
            detail.ForeColor = Quiet;
            detail.Anchor = AnchorStyles.None;
            detail.TextAlign = ContentAlignment.MiddleCenter;
            detail.MaximumSize = new Size(560, 0);
            detail.Margin = new Padding(3, 8, 3, 20);

            Style(again, settings.Text("text.reconnect", "Connect again"), Accent);
            Style(leave, settings.Text("text.close", "Close"), Ground);
            leave.FlatAppearance.BorderColor = Quiet;
            again.Click += delegate { attempt = 0; Connect(); };
            leave.Click += delegate { closing = true; Close(); };

            var buttons = new FlowLayoutPanel();
            buttons.AutoSize = true;
            buttons.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            buttons.Anchor = AnchorStyles.None;
            buttons.WrapContents = false;
            if (settings.RightToLeft)
            {
                buttons.RightToLeft = RightToLeft.Yes;
                headline.RightToLeft = RightToLeft.Yes;
                detail.RightToLeft = RightToLeft.Yes;
            }
            buttons.Controls.Add(again);
            buttons.Controls.Add(leave);

            notice.Dock = DockStyle.Fill;
            notice.BackColor = Ground;
            notice.ColumnCount = 1;
            notice.RowCount = 5;
            notice.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            notice.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
            notice.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            notice.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            notice.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            notice.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
            notice.Controls.Add(headline, 0, 1);
            notice.Controls.Add(detail, 0, 2);
            notice.Controls.Add(buttons, 0, 3);
            Controls.Add(notice);
        }

        private static void Style(Button b, string text, Color back)
        {
            b.Text = text;
            b.AutoSize = true;
            b.MinimumSize = new Size(140, 44);
            b.Padding = new Padding(12, 4, 12, 4);
            b.Margin = new Padding(6);
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderColor = back;
            b.BackColor = back;
            b.ForeColor = Ink;
            b.UseVisualStyleBackColor = false;
        }

        private void ShowNotice(string title, string text, bool canRetry, bool canLeave)
        {
            headline.Text = title;
            detail.Text = text;
            again.Visible = canRetry;
            leave.Visible = canLeave;
            notice.Visible = true;
            notice.BringToFront();
            if (canRetry) again.Focus();
            else if (canLeave) leave.Focus();
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
        [DllImport("user32.dll")]
        private static extern IntPtr GetSystemMenu(IntPtr window, bool revert);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool AppendMenu(IntPtr menu, uint flags, IntPtr id, string text);
        [DllImport("user32.dll")]
        private static extern int EnableMenuItem(IntPtr menu, int id, uint flags);
    }
}
