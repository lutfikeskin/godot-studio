// Windows lab utility. No global window moves. We inspect only our own game
// by HWND + PID and create the optional parent on the requested monitor.
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Drawing;
using System.Threading;

class LabWindow : Form {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Device {
        public int Size;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Description;
        public int Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Id;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Key;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left,top,right,bottom; }
    delegate bool MonitorCallback(IntPtr monitor,IntPtr hdc,ref Rect rect,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,MonitorCallback visit,IntPtr arg);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool EnumDisplayDevices(string display,int index,ref Device device,int flags);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect rect);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    protected override bool ShowWithoutActivation { get { return true; } }

    static int ListDisplays() {
        int n=0;
        // The same monitor order Godot 4.7 uses on Win32, not DISPLAYn - 1.
        bool result=EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr monitor,IntPtr hdc,ref Rect rect,IntPtr data) {
            var screen=Screen.FromPoint(new Point(rect.left+1,rect.top+1));
            var work=screen.WorkingArea;
            Device dev=new Device();
            dev.Size=Marshal.SizeOf(typeof(Device));
            string id="";
            if(EnumDisplayDevices(screen.DeviceName,0,ref dev,0)){
                var parts=dev.Id.Split('\\');
                if(parts.Length>=2)id=parts[1].ToUpperInvariant();
            }
            Console.WriteLine(String.Join("|",n++,screen.DeviceName,id,screen.Primary?1:0,
                rect.left,rect.top,rect.right,rect.bottom,work.Left,work.Top,work.Width,work.Height));
            return true;
        },IntPtr.Zero);
        return result ? 0 : 4;
    }

    [STAThread] public static int Main(string[] args) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        if(args.Length==1 && args[0]=="screens")return ListDisplays();
        if(args.Length==3 && args[0]=="check"){
            uint pid;Rect bounds;
            var handle=new IntPtr(long.Parse(args[1]));
            if(handle==IntPtr.Zero || GetWindowThreadProcessId(handle,out pid)==0 || pid!=uint.Parse(args[2]) || !GetWindowRect(handle,out bounds))return 2;
            Console.WriteLine(String.Join("|",GetParent(handle).ToInt64(),bounds.left,bounds.top,bounds.right,bounds.bottom));
            return 0;
        }
        if(args.Length!=4)return 3;
        using(var form=new LabWindow()){
            form.Text="Godot Studio / isolated host";
            form.StartPosition=FormStartPosition.Manual;
            form.FormBorderStyle=FormBorderStyle.None;
            form.ClientSize=new Size(int.Parse(args[0]),int.Parse(args[1]));
            form.Location=new Point(int.Parse(args[2]),int.Parse(args[3]));
            form.ShowInTaskbar=false;
            form.Shown+=delegate {
                Console.WriteLine(form.Handle.ToInt64());Console.Out.Flush();
                var t=new Thread(delegate(){Console.ReadLine();form.BeginInvoke(new Action(form.Close));});
                t.IsBackground=true;t.Start();
            };
            Application.Run(form);
        }
        return 0;
    }
}
