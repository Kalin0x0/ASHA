using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace Asha
{
    /// <summary>
    /// A button at the end of the bar that Windows lowers from the top of a full-screen
    /// desktop. The bar belongs to the control and takes no buttons, so this is a small
    /// window of its own that comes and goes with it.
    /// </summary>
    internal sealed class BarButton : Form
    {
        private const string BarClass = "BBarWindowClass";
        private const uint EventDestroyed = 0x8001, EventShown = 0x8002, EventMoved = 0x800B;

        private readonly Func<bool> wanted;
        private readonly FlatButton button;
        // Held here because the hook does not keep it alive.
        private readonly WindowEvent onEvent;
        private readonly IntPtr hook;
        // Not every step of the bar is announced while it moves.
        private readonly Timer watch = new Timer { Interval = 150 };
        private IntPtr bar;

        public BarButton(string text, Func<bool> wanted, Action pressed)
        {
            this.wanted = wanted;
            FormBorderStyle = FormBorderStyle.None;
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            BackColor = DesktopWindow.Ground;
            Text = text;
            button = new FlatButton { Text = text, Dock = DockStyle.Fill, BackColor = DesktopWindow.Ground, Glyph = true };
            // The desktop keeps the keyboard while somebody reaches for the button.
            button.StayUnfocused();
            button.Click += delegate { pressed(); };
            button.MouseLeave += delegate { Follow(); };
            Controls.Add(button);
            watch.Tick += delegate { Follow(); };

            onEvent = OnWindowEvent;
            hook = SetWinEventHook(EventDestroyed, EventMoved, IntPtr.Zero, onEvent, GetCurrentProcessId(), 0, 0);
        }

        /// <summary>Where the bar is, or was when it was seen last.</summary>
        public Rectangle Bar { get; private set; }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                const int WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
                var p = base.CreateParams;
                p.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                return p;
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                UnhookWinEvent(hook);
                watch.Dispose();
            }
            base.Dispose(disposing);
        }

        private void OnWindowEvent(IntPtr hook, uint what, IntPtr window, int part, int child, uint thread, uint time)
        {
            if (part != 0 || window == IntPtr.Zero || IsDisposed) return;
            if (window != bar)
            {
                if (what != EventShown || ClassOf(window) != BarClass) return;
                bar = window;
            }
            else if (what == EventDestroyed) bar = IntPtr.Zero;
            Follow();
        }

        public void Follow()
        {
            watch.Enabled = bar != IntPtr.Zero && IsWindowVisible(bar);
            // The bar goes up again once the pointer has left it, also when it is on its way here.
            if (Visible && Bounds.Contains(Cursor.Position)) return;
            Edges e;
            if (!watch.Enabled || !GetWindowRect(bar, out e) || !wanted())
            {
                Hide();
                return;
            }
            var place = Rectangle.FromLTRB(e.Left, e.Top, e.Right, e.Bottom);
            var screen = Screen.FromPoint(new Point(place.X + place.Width / 2, place.Bottom - 1)).Bounds;
            if (place.Top < screen.Top || place.Height < 8)
            {
                // Half way up it would show on a screen that stands above this one.
                Hide();
                return;
            }
            Bar = place;
            button.Scale = place.Height / 32f;
            var width = button.Needed;
            var x = place.Right + width <= screen.Right ? place.Right : place.Left - width;
            Bounds = new Rectangle(x, place.Top, width, place.Height);
            if (!Visible) Show();
        }

        private static string ClassOf(IntPtr window)
        {
            var name = new StringBuilder(32);
            GetClassName(window, name, name.Capacity);
            return name.ToString();
        }

        private delegate void WindowEvent(IntPtr hook, uint what, IntPtr window, int part, int child, uint thread, uint time);

        [StructLayout(LayoutKind.Sequential)]
        private struct Edges { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")]
        private static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module, WindowEvent handler, uint process, uint thread, uint flags);
        [DllImport("user32.dll")]
        private static extern bool UnhookWinEvent(IntPtr hook);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr window, out Edges edges);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentProcessId();
    }

    /// <summary>The screens as they stand on the desk, to pick the ones the desktop fills.</summary>
    internal sealed class ScreenPicker : Form
    {
        private readonly Settings settings;
        private readonly List<ScreenTile> tiles = new List<ScreenTile>();
        private readonly Label status = new Label();
        private readonly FlatButton apply = new FlatButton();
        private readonly Action<List<Screen>> picked;
        private readonly float scale;
        private bool closing;

        /// <param name="anchor">The middle of its upper edge.</param>
        public ScreenPicker(Settings settings, List<Screen> filled, Point anchor, Action<List<Screen>> picked)
        {
            this.settings = settings;
            this.picked = picked;
            var home = Screen.FromPoint(anchor);
            scale = ScaleOf(home);

            FormBorderStyle = FormBorderStyle.None;
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            BackColor = DesktopWindow.Raised;
            ForeColor = DesktopWindow.Ink;
            Font = new Font("Segoe UI", 13 * scale, GraphicsUnit.Pixel);
            Text = settings.Text("text.screens", "Monitors");

            var inner = Units(400);
            var title = new Label
            {
                Text = Text,
                Font = new Font("Segoe UI Semibold", 16 * scale, GraphicsUnit.Pixel),
                Bounds = new Rectangle(Units(20), Units(16), inner, Units(26)),
            };
            Controls.Add(title);

            var map = AddTiles(filled, new Rectangle(Units(20), title.Bottom + Units(10), inner, Units(190)));

            // Two lines, so that nothing moves when the text gets longer.
            status.Bounds = new Rectangle(Units(20), map.Bottom + Units(10), inner, Units(38));
            Controls.Add(status);

            var cancel = new FlatButton();
            Arrange(cancel, settings.Text("text.cancel", "Cancel"), DesktopWindow.Raised);
            Arrange(apply, settings.Text("text.screensApply", "Apply"), DesktopWindow.Accent);
            cancel.Outline = true;
            var right = Units(20) + inner;
            var top = status.Bottom + Units(10);
            // The one that counts is at the end of the line, which is on the left in Persian.
            if (settings.RightToLeft)
            {
                foreach (var label in new[] { title, status }) label.RightToLeft = RightToLeft.Yes;
                apply.Location = new Point(Units(20), top);
                cancel.Location = new Point(apply.Right + Units(8), top);
            }
            else
            {
                apply.Location = new Point(right - apply.Width, top);
                cancel.Location = new Point(apply.Left - Units(8) - cancel.Width, top);
            }
            cancel.Click += delegate { Close(); };
            apply.Click += delegate { Apply(); };
            Controls.Add(cancel);
            Controls.Add(apply);
            AcceptButton = apply;
            CancelButton = cancel;

            ClientSize = new Size(right + Units(20), top + apply.Height + Units(20));
            var area = home.WorkingArea;
            Location = new Point(
                Math.Max(area.Left, Math.Min(anchor.X - Width / 2, area.Right - Width)),
                Math.Max(area.Top, Math.Min(anchor.Y, area.Bottom - Height)));
            Explain();
        }

        /// <summary>Closed by a click elsewhere, where the person now wants to be.</summary>
        public bool LeftAlone { get; private set; }

        private int Units(int size) { return (int)Math.Round(size * scale); }

        /// <summary>One button per screen, in the place and the proportions of the real one.</summary>
        private Rectangle AddTiles(List<Screen> filled, Rectangle room)
        {
            var screens = new List<Screen>(Screen.AllScreens);
            screens.Sort(delegate(Screen a, Screen b)
            {
                return a.Bounds.X != b.Bounds.X ? a.Bounds.X.CompareTo(b.Bounds.X) : a.Bounds.Y.CompareTo(b.Bounds.Y);
            });
            var desk = screens[0].Bounds;
            foreach (var screen in screens) desk = Rectangle.Union(desk, screen.Bounds);
            var ratio = Math.Min((float)room.Width / desk.Width, (float)room.Height / desk.Height);
            var map = new Rectangle(room.X + (int)(room.Width - desk.Width * ratio) / 2, room.Y, (int)(desk.Width * ratio), (int)(desk.Height * ratio));

            var gap = Units(2);
            foreach (var screen in screens)
            {
                var b = screen.Bounds;
                var tile = new ScreenTile(screen, scale);
                tile.Bounds = Rectangle.FromLTRB(
                    map.X + (int)((b.Left - desk.X) * ratio) + gap,
                    map.Y + (int)((b.Top - desk.Y) * ratio) + gap,
                    map.X + (int)((b.Right - desk.X) * ratio) - gap,
                    map.Y + (int)((b.Bottom - desk.Y) * ratio) - gap);
                tile.Text = Digits((tiles.Count + 1).ToString());
                tile.Detail = Digits(b.Width + " × " + b.Height);
                tile.AccessibleName = string.Format(settings.Text("text.screen", "Monitor {0}"), tile.Text) + ", " + tile.Detail
                    + (screen.Primary ? ", " + settings.Text("text.screenMain", "Main monitor") : "");
                tile.Checked = filled.Contains(screen);
                tile.CheckedChanged += delegate { Explain(); };
                tiles.Add(tile);
                Controls.Add(tile);
            }
            return map;
        }

        private void Arrange(FlatButton b, string text, Color back)
        {
            b.Text = text;
            b.BackColor = back;
            b.Scale = scale;
            b.Size = new Size(Math.Max(Units(104), b.Needed), Units(36));
        }

        private List<Screen> Chosen()
        {
            var chosen = new List<Screen>();
            foreach (var tile in tiles) if (tile.Checked) chosen.Add(tile.Screen);
            return chosen;
        }

        private void Explain()
        {
            var chosen = Chosen();
            var valid = Connected(chosen);
            status.Text = !valid
                ? chosen.Count == 0
                    ? settings.Text("text.screensNone", "Choose at least one monitor.")
                    : settings.Text("text.screensApart", "These monitors do not touch.")
                : chosen.Count == tiles.Count
                    ? settings.Text("text.screensAll", "All monitors are used.")
                    : string.Format(
                        settings.Text("text.screensSome", "Used: {0} of {1} monitors."),
                        Digits(chosen.Count.ToString()), Digits(tiles.Count.ToString()));
            status.ForeColor = valid ? DesktopWindow.Quiet : DesktopWindow.Warning;
            apply.Enabled = valid;
            apply.AccessibleDescription = status.Text;
        }

        /// <summary>Windows wants one connected area: every screen reached from the first over shared edges.</summary>
        private static bool Connected(List<Screen> screens)
        {
            if (screens.Count == 0) return false;
            var reached = new List<Screen> { screens[0] };
            for (var i = 0; i < reached.Count; i++)
            {
                foreach (var screen in screens) if (!reached.Contains(screen) && Touch(reached[i].Bounds, screen.Bounds)) reached.Add(screen);
            }
            return reached.Count == screens.Count;
        }

        private static bool Touch(Rectangle a, Rectangle b)
        {
            var x = Math.Max(a.Left, b.Left) - Math.Min(a.Right, b.Right);
            var y = Math.Max(a.Top, b.Top) - Math.Min(a.Bottom, b.Bottom);
            return (x <= 2 && y < 0) || (y <= 2 && x < 0);
        }

        private string Digits(string text)
        {
            if (!settings.RightToLeft) return text;
            var persian = new StringBuilder(text.Length);
            foreach (var c in text) persian.Append(c >= '0' && c <= '9' ? (char)(c - '0' + '\u06F0') : c);
            return persian.ToString();
        }

        private void Apply()
        {
            var chosen = Chosen();
            Close();
            picked(chosen);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            Activate();
            tiles[0].Focus();
        }

        /// <summary>Like a menu, it is gone once somebody clicks elsewhere.</summary>
        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            if (closing) return;
            LeftAlone = true;
            Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            closing = true;
            base.OnFormClosing(e);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // Round corners, where Windows has them.
            var round = 2;
            DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));
        }

        protected override CreateParams CreateParams
        {
            get
            {
                const int CS_DROPSHADOW = 0x00020000;
                var p = base.CreateParams;
                p.ClassStyle |= CS_DROPSHADOW;
                return p;
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (var pen = new Pen(DesktopWindow.Line)) e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
        }

        private static float ScaleOf(Screen screen)
        {
            uint x, y;
            var middle = new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.Bounds.Y + screen.Bounds.Height / 2);
            try { return GetDpiForMonitor(MonitorFromPoint(middle, 2), 0, out x, out y) == 0 ? x / 96f : 1f; }
            catch (EntryPointNotFoundException) { return 1f; }
        }

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromPoint(Point point, uint flags);
        [DllImport("shcore.dll")]
        private static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    }

    /// <summary>One screen on the map. Pressed means that the desktop fills it.</summary>
    internal sealed class ScreenTile : CheckBox
    {
        private readonly float scale;
        private bool hovered;

        public ScreenTile(Screen screen, float scale)
        {
            Screen = screen;
            this.scale = scale;
            Appearance = Appearance.Button;
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        public Screen Screen { get; private set; }
        /// <summary>The second line, its size.</summary>
        public string Detail { get; set; }

        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = false; Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(DesktopWindow.Raised);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var area = new RectangleF(1.5f, 1.5f, Width - 4, Height - 4);
            using (var shape = FlatButton.Round(area, 6 * scale))
            {
                using (var fill = new SolidBrush(Checked ? DesktopWindow.Chosen : hovered ? DesktopWindow.Hover : DesktopWindow.Raised)) g.FillPath(fill, shape);
                using (var pen = new Pen(Checked || hovered ? DesktopWindow.Bright : DesktopWindow.Line, Checked ? 1.6f * scale : 1f))
                {
                    if (!Checked) pen.DashStyle = DashStyle.Dash;
                    g.DrawPath(pen, shape);
                }
            }
            if (Checked)
            {
                using (var pen = new Pen(DesktopWindow.Bright, 1.8f * scale))
                {
                    var x = Width - 17 * scale;
                    var y = 12 * scale;
                    g.DrawLines(pen, new[] { new PointF(x, y), new PointF(x + 3 * scale, y + 3 * scale), new PointF(x + 9 * scale, y - 4 * scale) });
                }
            }

            const TextFormatFlags flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine;
            var ink = Checked || hovered ? DesktopWindow.Ink : DesktopWindow.Quiet;
            using (var large = new Font("Segoe UI Semibold", 16 * scale, GraphicsUnit.Pixel))
            using (var small = new Font("Segoe UI", 11 * scale, GraphicsUnit.Pixel))
            {
                var top = (Height - large.Height - small.Height) / 2;
                TextRenderer.DrawText(g, Text, large, new Rectangle(0, top, Width, large.Height), ink, flags);
                TextRenderer.DrawText(g, Detail, small, new Rectangle(0, top + large.Height, Width, small.Height), ink, flags);
            }
            if (Focused && ShowFocusCues) FlatButton.DrawFocus(g, ClientRectangle, 5 * scale, scale);
        }
    }

    internal sealed class FlatButton : Button
    {
        private bool hovered;
        private bool held;
        private float scale = 1f;

        public FlatButton()
        {
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        /// <summary>Draws two small screens in front of the text.</summary>
        public bool Glyph { get; set; }
        public bool Outline { get; set; }

        public new float Scale
        {
            get { return scale; }
            set
            {
                if (scale == value && Font.Unit == GraphicsUnit.Pixel) return;
                scale = value;
                Font = new Font("Segoe UI", 13 * scale, GraphicsUnit.Pixel);
            }
        }

        public int Needed
        {
            get { return TextRenderer.MeasureText(Text, Font, Size.Empty, TextFormatFlags.NoPadding).Width + (int)((Glyph ? 50 : 32) * scale); }
        }

        public void StayUnfocused()
        {
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
        }

        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = false; Invalidate(); }
        protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); held = true; Invalidate(); }
        protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); held = false; Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var back = !Enabled ? DesktopWindow.Hover
                : hovered && !held ? ControlPaint.Light(BackColor, BackColor == DesktopWindow.Accent ? 0.25f : 0.1f)
                : BackColor;
            var ink = Enabled ? DesktopWindow.Ink : DesktopWindow.Quiet;
            if (Glyph) using (var fill = new SolidBrush(back)) g.FillRectangle(fill, ClientRectangle);
            else
            {
                using (var shape = Round(new RectangleF(0.5f, 0.5f, Width - 2, Height - 2), 8 * scale))
                {
                    using (var fill = new SolidBrush(back)) g.FillPath(fill, shape);
                    if (Outline) using (var pen = new Pen(DesktopWindow.Line)) g.DrawPath(pen, shape);
                }
            }

            var text = ClientRectangle;
            if (Glyph)
            {
                var x = 13 * scale;
                var y = Height / 2f - 6 * scale;
                using (var pen = new Pen(ink, 1.3f * scale))
                {
                    g.DrawRectangle(pen, x, y, 9 * scale, 7 * scale);
                    g.DrawLines(pen, new[]
                    {
                        new PointF(x + 12 * scale, y + 4 * scale), new PointF(x + 16 * scale, y + 4 * scale),
                        new PointF(x + 16 * scale, y + 11 * scale), new PointF(x + 5 * scale, y + 11 * scale), new PointF(x + 5 * scale, y + 10 * scale),
                    });
                }
                text = Rectangle.FromLTRB((int)(36 * scale), 0, Width - (int)(12 * scale), Height);
            }
            TextRenderer.DrawText(g, Text, Font, text, ink,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
            if (Focused && ShowFocusCues) DrawFocus(g, ClientRectangle, 7 * scale, scale);
        }

        internal static void DrawFocus(Graphics g, Rectangle area, float radius, float scale)
        {
            using (var shape = Round(new RectangleF(2.5f * scale, 2.5f * scale, area.Width - 6 * scale, area.Height - 6 * scale), radius))
            using (var pen = new Pen(DesktopWindow.Ink, 2 * scale)) g.DrawPath(pen, shape);
        }

        internal static GraphicsPath Round(RectangleF r, float radius)
        {
            var path = new GraphicsPath();
            var d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}
