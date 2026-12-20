# Turns a real Windows contrast theme on or off for the signed-in session, through the same system call the
# Settings app uses (SystemParametersInfo, SPI_SETHIGHCONTRAST). Used by the docs-forced-colors-windows platform
# suite (.github/platform-suites.json) so a browser reports `forced-colors: active` from Windows itself, with no
# emulation. Usage: pwsh -File docs/scripts/windows-contrast-theme.ps1 on|off
param([ValidateSet('on', 'off')][string]$State = 'on')
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Contrast {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	public struct HIGHCONTRAST { public int cbSize; public int dwFlags; public IntPtr lpszDefaultScheme; }
	[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
	public static extern bool SystemParametersInfo(int action, int param, ref HIGHCONTRAST value, int winIni);
}
"@
$SPI_GETHIGHCONTRAST = 0x42; $SPI_SETHIGHCONTRAST = 0x43; $HCF_HIGHCONTRASTON = 1; $SPIF_UPDATE_AND_SEND = 3
$hc = New-Object Contrast+HIGHCONTRAST
$hc.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($hc)
$hc.dwFlags = if ($State -eq 'on') { $HCF_HIGHCONTRASTON } else { 0 }
if (-not [Contrast]::SystemParametersInfo($SPI_SETHIGHCONTRAST, $hc.cbSize, [ref]$hc, $SPIF_UPDATE_AND_SEND)) {
	throw "SystemParametersInfo(SPI_SETHIGHCONTRAST) failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}
$check = New-Object Contrast+HIGHCONTRAST
$check.cbSize = $hc.cbSize
[void][Contrast]::SystemParametersInfo($SPI_GETHIGHCONTRAST, $check.cbSize, [ref]$check, 0)
$on = ($check.dwFlags -band $HCF_HIGHCONTRASTON) -ne 0
Write-Output "windows-contrast-theme: requested $State, Windows reports high contrast $(if ($on) { 'ON' } else { 'OFF' })"
if ($on -ne ($State -eq 'on')) { exit 1 }
