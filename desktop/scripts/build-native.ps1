# Builds native\AshaDesktop.exe with what every Windows brings along: the C#
# compiler of the .NET Framework and the type library inside mstscax.dll. The
# interop types are embedded, so the result is one file without a runtime to
# install.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'dist\native'
New-Item -ItemType Directory -Force $out | Out-Null

$interop = Join-Path $out 'MSTSCLib.dll'
if (-not (Test-Path $interop)) {
  Add-Type -TypeDefinition @'
using System;
using System.Reflection;
using System.Reflection.Emit;
using System.Runtime.InteropServices;

public class TypeLibraryImport : ITypeLibImporterNotifySink
{
    [DllImport("oleaut32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void LoadTypeLibEx(string file, int kind, [MarshalAs(UnmanagedType.Interface)] out object lib);

    public static void Run(string source, string target)
    {
        object lib;
        LoadTypeLibEx(source, 2, out lib);
        var assembly = new TypeLibConverter().ConvertTypeLibToAssembly(
            lib, System.IO.Path.GetFileName(target), TypeLibImporterFlags.None, new TypeLibraryImport(), null, null, "MSTSCLib", null);
        assembly.Save(System.IO.Path.GetFileName(target));
    }

    public void ReportEvent(ImporterEventKind kind, int code, string message) { }
    public Assembly ResolveRef(object lib) { throw new NotSupportedException(); }
}
'@
  Push-Location $out
  [Environment]::CurrentDirectory = $out
  try { [TypeLibraryImport]::Run("$env:SystemRoot\System32\mstscax.dll", $interop) } finally { Pop-Location }
}

$csc = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$exe = Join-Path $out 'AshaDesktop.exe'
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /warn:4 `
  "/out:$exe" "/link:$interop" `
  "/win32manifest:$root\native\AshaDesktop.manifest" "/win32icon:$root\assets\icon.ico" `
  /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll `
  (Get-ChildItem "$root\native\*.cs").FullName
if ($LASTEXITCODE -ne 0) { throw "csc failed with $LASTEXITCODE" }
Write-Output "built $exe"
