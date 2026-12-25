# Serves the app to your browser, on this PC only. Nothing to install.
param([switch]$NoBrowser, [string]$BatchFolder, [string]$BackupFolder)
$port = 8791
$types = @{ 'index.html' = 'text/html'; 'style.css' = 'text/css'; 'extract.js' = 'text/javascript'; 'ai.js' = 'text/javascript'
            'noai.js' = 'text/javascript'; 'demo.js' = 'text/javascript'; 'source.js' = 'text/javascript'; 'app.js' = 'text/javascript'
            'visuals.js' = 'text/javascript'; 'backup.js' = 'text/javascript'; 'sw.js' = 'text/javascript'
            'manifest.webmanifest' = 'application/manifest+json'; 'icon-180.png' = 'image/png'; 'icon-512.png' = 'image/png' }
$batch = @()
if ($BatchFolder) {
    $batch = @(Get-ChildItem -LiteralPath $BatchFolder -Recurse -File | Where-Object { $_.Extension -in '.pdf', '.pptx', '.ppt' -and $_.Name -notlike '~$*' } | Sort-Object Length)
    New-Item -ItemType Directory -Force $BackupFolder | Out-Null
}
# Used only in batch mode, to read your folder and write the backup.
function Invoke-Batch($context, $path) {
    $request = $context.Request
    if (-not $BatchFolder -or $request.Headers['X-Fichette'] -ne '1') { $context.Response.StatusCode = 403; return }
    if ($path -eq '/batch/list') {
        $names = @($batch | ForEach-Object { $_.FullName.Substring($BatchFolder.TrimEnd('\').Length + 1).Replace('\', '/') })
        $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $names))
        $context.Response.ContentType = 'application/json; charset=utf-8'
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } elseif ($path -eq '/batch/file') {
        $stream = [IO.File]::OpenRead($batch[[int]$request.QueryString['i']].FullName)
        try { $context.Response.ContentLength64 = $stream.Length; $stream.CopyTo($context.Response.OutputStream) } finally { $stream.Close() }
    } elseif ($path -eq '/batch/save' -and $request.Headers['Origin'] -eq "http://localhost:$port" -and $request.QueryString['name'] -match '^fichette-backup-\d+\.json$') {
        $stream = [IO.File]::Create((Join-Path $BackupFolder $request.QueryString['name']))
        try { $request.InputStream.CopyTo($stream) } finally { $stream.Close() }
    } else { $context.Response.StatusCode = 404 }
}
# Turns a PowerPoint into a PDF with the PowerPoint installed on this PC, so slides can be read in the app.
function Convert-Slides($context) {
    $request = $context.Request
    # Only the app itself may ask: other websites cannot send this header from their own address.
    if ($request.Headers['Origin'] -ne "http://localhost:$port" -or $request.Headers['X-Fichette'] -ne '1') { $context.Response.StatusCode = 403; return }
    $ext = if ($request.QueryString['ext'] -eq 'ppt') { 'ppt' } else { 'pptx' }
    $base = Join-Path ([IO.Path]::GetTempPath()) ("fichette-" + [guid]::NewGuid())
    $in = "$base.$ext"; $out = "$base.pdf"
    try {
        $stream = [IO.File]::Create($in)
        try { $request.InputStream.CopyTo($stream) } finally { $stream.Close() }
        $app = New-Object -ComObject PowerPoint.Application
        $alreadyOpen = $app.Presentations.Count
        $security = $app.AutomationSecurity
        $app.AutomationSecurity = 3   # never run macros
        try {
            $deck = $app.Presentations.Open($in, -1, 0, 0)   # read only, no window
            foreach ($slide in $deck.Slides) { $slide.SlideShowTransition.Hidden = 0 }   # keep slide numbers aligned
            $deck.SaveAs($out, 32)   # 32 = PDF
            $deck.Close()
        } finally {
            $app.AutomationSecurity = $security
            if ($alreadyOpen -eq 0 -and $app.Presentations.Count -eq 0) { $app.Quit() }
        }
        $bytes = [IO.File]::ReadAllBytes($out)
        $context.Response.ContentType = 'application/pdf'
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch {
        Write-Host "Slide conversion failed: $_"
        $context.Response.StatusCode = 500
    } finally {
        Remove-Item $in, $out -Force -ErrorAction SilentlyContinue
    }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try { $listener.Start() } catch { Write-Host "Fichette is already running."; if (-not $NoBrowser) { Start-Process "http://localhost:$port/" }; return }
Write-Host "Fichette is running at http://localhost:$port/  (close this window to stop it)"
if (-not $NoBrowser) { Start-Process "http://localhost:$port/" }
while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
        if ($context.Request.HttpMethod -eq 'POST' -and $context.Request.Url.AbsolutePath -eq '/convert') { Convert-Slides $context; continue }
        if ($context.Request.Url.AbsolutePath -like '/batch/*') { Invoke-Batch $context $context.Request.Url.AbsolutePath; continue }
        $name = $context.Request.Url.AbsolutePath.TrimStart('/')
        if ($name -eq '') { $name = 'index.html' }
        if ($types.ContainsKey($name)) {
            $bytes = [System.IO.File]::ReadAllBytes((Join-Path $PSScriptRoot $name))
            $context.Response.ContentType = "$($types[$name]); charset=utf-8"
            $context.Response.Headers.Add('Cache-Control', 'no-store')
            $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else { $context.Response.StatusCode = 404 }
    } catch { Write-Host $_ }
    finally { try { $context.Response.Close() } catch {} }
}
