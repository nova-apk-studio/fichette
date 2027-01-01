# Serves the app to your browser, on this PC only. Nothing to install.
param([switch]$NoBrowser, [string]$BatchFolder, [string]$BackupFolder)
$port = 8791
# The app is the web files beside this script. Scripts of this PC (.ps1, .cmd) are never served or replaced.
$types = @{ '.html' = 'text/html'; '.css' = 'text/css'; '.js' = 'text/javascript'; '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'; '.png' = 'image/png' }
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
    # Only the app itself may ask: from this PC or your published copy. Other websites are refused.
    $origin = $request.Headers['Origin']
    $published = 'https://nova-apk-studio.github.io'
    # Your NAS address (one line in nas-origin.txt) may ask for this conversion.
    $nasFile = Join-Path $PSScriptRoot 'nas-origin.txt'
    $allowed = @($published) + @(if (Test-Path -LiteralPath $nasFile) { "$(Get-Content -LiteralPath $nasFile -TotalCount 1)".Trim().TrimEnd('/') }) | Where-Object { $_ -match '^https://' }
    if ($allowed -contains $origin) {
        $context.Response.Headers.Add('Access-Control-Allow-Origin', $origin)
        if ($request.HttpMethod -eq 'OPTIONS') {
            $context.Response.Headers.Add('Access-Control-Allow-Methods', 'POST')
            $context.Response.Headers.Add('Access-Control-Allow-Headers', 'X-Fichette, Content-Type')
            $context.Response.Headers.Add('Access-Control-Allow-Private-Network', 'true')
            $context.Response.StatusCode = 204; return
        }
    }
    if (($origin -ne "http://localhost:$port" -and $allowed -notcontains $origin) -or $request.Headers['X-Fichette'] -ne '1' -or $request.HttpMethod -ne 'POST') { $context.Response.StatusCode = 403; return }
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
        $why = [Text.Encoding]::UTF8.GetBytes([string]$_.Exception.Message)
        $context.Response.OutputStream.Write($why, 0, $why.Length)
    } finally {
        Remove-Item $in, $out -Force -ErrorAction SilentlyContinue
    }
}

# "Claude, your plan": runs the Claude Code installed on this PC, signed in with your own account.
$claude = @((Join-Path $env:USERPROFILE '.local\bin\claude.exe'), (Get-Command claude.exe -ErrorAction SilentlyContinue).Source) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
$jobs = @{}
function ConvertTo-Argument([string]$a) { '"' + (($a -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"' }
function Start-Claude([string[]]$arguments, [string]$stdin) {
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $claude
    $info.Arguments = ($arguments | ForEach-Object { ConvertTo-Argument $_ }) -join ' '
    $info.UseShellExecute = $false; $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $info.WorkingDirectory = [IO.Path]::GetTempPath()
    # Always use your own sign-in, never a key or settings left in the environment.
    @($info.EnvironmentVariables.Keys) | Where-Object { $_ -match '^(ANTHROPIC_|CLAUDE)' -and $_ -ne 'CLAUDE_CONFIG_DIR' } | ForEach-Object { $info.EnvironmentVariables.Remove($_) }
    $p = [Diagnostics.Process]::Start($info)
    $job = @{ process = $p; out = $p.StandardOutput.ReadToEndAsync(); err = $p.StandardError.ReadToEndAsync() }
    $bytes = [Text.Encoding]::UTF8.GetBytes($stdin)
    $p.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
    $p.StandardInput.Close()
    return $job
}
function Send-Json($context, $value) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $value -Compress))
    $context.Response.ContentType = 'application/json; charset=utf-8'
    $context.Response.Headers.Add('Cache-Control', 'no-store')
    $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}
function Invoke-Claude($context, $path) {
    $request = $context.Request
    # Only the app itself may ask: from this PC, or from your published copy of it. Other websites are refused.
    $origin = $request.Headers['Origin']
    $published = 'https://nova-apk-studio.github.io'
    # Your NAS address (nas-origin.txt) may use Claude too: allowed by you on 30/12/2026.
    $nasFile = Join-Path $PSScriptRoot 'nas-origin.txt'
    $allowed = @($published) + @(if (Test-Path -LiteralPath $nasFile) { "$(Get-Content -LiteralPath $nasFile -TotalCount 1)".Trim().TrimEnd('/') }) | Where-Object { $_ -match '^https://' }
    if ($origin -and $origin -ne "http://localhost:$port" -and $allowed -notcontains $origin) { $context.Response.StatusCode = 403; return }
    if ($allowed -contains $origin) {
        $context.Response.Headers.Add('Access-Control-Allow-Origin', $origin)
        if ($request.HttpMethod -eq 'OPTIONS') {   # the browser asks permission first
            $context.Response.Headers.Add('Access-Control-Allow-Methods', 'GET, POST')
            $context.Response.Headers.Add('Access-Control-Allow-Headers', 'X-Fichette')
            $context.Response.Headers.Add('Access-Control-Allow-Private-Network', 'true')
            $context.Response.StatusCode = 204; return
        }
    }
    if ($request.Headers['X-Fichette'] -ne '1' -or ($request.HttpMethod -eq 'POST' -and -not $origin)) { $context.Response.StatusCode = 403; return }
    if ($path -eq '/claude/status') {
        $signedIn = $false
        if ($claude) {
            $job = Start-Claude @('auth', 'status') ''
            if ($job.process.WaitForExit(20000)) { try { $signedIn = [bool](($job.out.Result | ConvertFrom-Json).loggedIn) } catch {} }
        }
        Send-Json $context @{ installed = [bool]$claude; signedIn = $signedIn }
    } elseif ($path -eq '/claude/start' -and $request.HttpMethod -eq 'POST' -and $claude) {
        $reader = New-Object IO.StreamReader($request.InputStream, [Text.Encoding]::UTF8)
        Add-Type -AssemblyName System.Web.Extensions   # the PDF makes this too big for ConvertFrom-Json
        $json = New-Object Web.Script.Serialization.JavaScriptSerializer
        $json.MaxJsonLength = [int]::MaxValue
        $ask = $json.DeserializeObject($reader.ReadToEnd())
        if ($ask.model -notmatch '^claude-[a-z0-9-]+$') { $context.Response.StatusCode = 400; return }
        # The document is untrusted: Claude gets no tools on this PC, at most web search.
        $tools = if ($ask.research) { 'WebSearch' } else { '' }
        $format = if ($ask.pdf) { @('--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose') } else { @('--output-format', 'json') }
        $arguments = @('-p') + $format + @('--model', $ask.model, '--safe-mode', '--strict-mcp-config', '--no-session-persistence',
                       '--tools', $tools, '--system-prompt', $ask.system, '--json-schema', $ask.schema)
        if ($tools) { $arguments += @('--allowedTools', $tools) }
        $id = [guid]::NewGuid().ToString('N')
        $stdin = [string]$ask.prompt
        if ($ask.pdf) {
            # The PDF goes to Claude as it is, beside the question: Claude still gets no access to your files.
            if ($ask.pdf -notmatch '^[A-Za-z0-9+/=]+$') { $context.Response.StatusCode = 400; return }
            $stdin = '{"type":"user","message":{"role":"user","content":[{"type":"document","source":{"type":"base64","media_type":"application/pdf","data":"' + $ask.pdf + '"}},{"type":"text","text":' + $json.Serialize($stdin) + '}]}}' + "`n"
        }
        $jobs[$id] = Start-Claude $arguments $stdin
        $jobs[$id].stream = [bool]$ask.pdf
        Send-Json $context @{ id = $id }
    } else {
        $job = $jobs[[string]$request.QueryString['id']]
        if (-not $job) { $context.Response.StatusCode = 404; return }
        if ($path -eq '/claude/stop' -and $request.HttpMethod -eq 'POST') {
            if (-not $job.process.HasExited) { $job.process.Kill() }
            $jobs.Remove($request.QueryString['id']); Send-Json $context @{ stopped = $true }
        } elseif ($path -eq '/claude/job') {
            if (-not $job.process.HasExited) { Send-Json $context @{ done = $false }; return }
            $jobs.Remove($request.QueryString['id'])
            $output = [string]$job.out.Result
            if ($job.stream) { $output = [string]($output -split "`n" | Where-Object { $_ -match '"type":"result"' } | Select-Object -Last 1) }
            Send-Json $context @{ done = $true; output = $output; error = [string]$job.err.Result }
        } else { $context.Response.StatusCode = 404 }
    }
}

# New versions come from the app folder on your NAS (one line in nas-folder.txt).
function Get-AppVersion([string]$folder) {
    try { return [int](Get-Content -LiteralPath (Join-Path $folder 'version.json') -Raw -ErrorAction Stop | ConvertFrom-Json).version } catch { return 0 }
}
function Invoke-Update($context, $path) {
    $request = $context.Request
    $file = Join-Path $PSScriptRoot 'nas-folder.txt'
    $nas = if (Test-Path -LiteralPath $file) { "$(Get-Content -LiteralPath $file -TotalCount 1)".Trim() }
    if ($path -eq '/update/status') { Send-Json $context @{ local = (Get-AppVersion $PSScriptRoot); nas = $(if ($nas) { Get-AppVersion $nas } else { 0 }) }; return }
    # Only the app on this PC may replace its own files.
    if ($path -ne '/update/apply' -or $request.HttpMethod -ne 'POST' -or $request.Headers['X-Fichette'] -ne '1' -or $request.Headers['Origin'] -ne "http://localhost:$port") { $context.Response.StatusCode = 403; return }
    if (-not $nas -or (Get-AppVersion $nas) -le (Get-AppVersion $PSScriptRoot)) { $context.Response.StatusCode = 409; return }
    $new = @(Get-ChildItem -LiteralPath $nas -File | Where-Object { $types.ContainsKey($_.Extension.ToLower()) })
    $old = Join-Path $PSScriptRoot '_before-update'
    New-Item -ItemType Directory -Force $old | Out-Null
    foreach ($f in $new) {
        $here = Join-Path $PSScriptRoot $f.Name
        if (Test-Path -LiteralPath $here) { Copy-Item -LiteralPath $here -Destination $old -Force }
    }
    # version.json last: an interrupted copy is offered again.
    foreach ($f in @($new | Sort-Object { $_.Name -eq 'version.json' })) { Copy-Item -LiteralPath $f.FullName -Destination $PSScriptRoot -Force -ErrorAction Stop }
    Send-Json $context @{ updated = (Get-AppVersion $PSScriptRoot) }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try { $listener.Start() } catch { Write-Host "Fichette is already running."; if (-not $NoBrowser) { Start-Process "http://localhost:$port/" }; return }
Write-Host "Fichette is running at http://localhost:$port/  (close this window to stop it)"
if (-not $NoBrowser) { Start-Process "http://localhost:$port/" }
while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
        if ($context.Request.Url.AbsolutePath -eq '/convert') { Convert-Slides $context; continue }
        if ($context.Request.Url.AbsolutePath -like '/claude/*') { Invoke-Claude $context $context.Request.Url.AbsolutePath; continue }
        if ($context.Request.Url.AbsolutePath -like '/batch/*') { Invoke-Batch $context $context.Request.Url.AbsolutePath; continue }
        if ($context.Request.Url.AbsolutePath -like '/update/*') { Invoke-Update $context $context.Request.Url.AbsolutePath; continue }
        $name = $context.Request.Url.AbsolutePath.TrimStart('/')
        if ($name -eq '') { $name = 'index.html' }
        $file = if ($name -match '^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$') { Join-Path $PSScriptRoot $name }
        $type = if ($file) { $types[[IO.Path]::GetExtension($name).ToLower()] }
        if ($type -and (Test-Path -LiteralPath $file -PathType Leaf)) {
            $bytes = [System.IO.File]::ReadAllBytes($file)
            $context.Response.ContentType = "$type; charset=utf-8"
            $context.Response.Headers.Add('Cache-Control', 'no-store')
            $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else { $context.Response.StatusCode = 404 }
    } catch { Write-Host $_ }
    finally { try { $context.Response.Close() } catch {} }
}
