if ($Global:__LunaState) { return }
$Global:__LunaState = @{ LastId = -1; Esc = [char]0x1b; Bel = [char]7; Prompt = $function:prompt; ReadLine = $null }

function Global:__Luna-Escape([string]$Value) {
    $out = [System.Text.StringBuilder]::new()
    foreach ($c in $Value.ToCharArray()) {
        if ($c -eq [char]'\') { [void]$out.Append('\\') }
        elseif ([int]$c -lt 0x20 -or $c -eq [char]';') { [void]$out.Append(('\x{0:x2}' -f [int]$c)) }
        else { [void]$out.Append($c) }
    }
    $out.ToString()
}

function Global:__Luna-Osc([string]$Body) {
    "$($Global:__LunaState.Esc)]633;$Body$($Global:__LunaState.Bel)"
}

function Global:prompt {
    $code = if ($?) { 0 } elseif ($LASTEXITCODE) { $LASTEXITCODE } else { 1 }
    $s = $Global:__LunaState
    $last = Get-History -Count 1
    $out = ''
    if ($s.LastId -ne -1) {
        if ($last -and $last.Id -ne $s.LastId) {
            $out += __Luna-Osc "E;$(__Luna-Escape $last.CommandLine)"
            $out += __Luna-Osc "D;$code"
        } else {
            $out += __Luna-Osc 'D'
        }
    }
    $out += __Luna-Osc "P;Cwd=$(__Luna-Escape $executionContext.SessionState.Path.CurrentLocation.ProviderPath)"
    $out += __Luna-Osc 'A'
    $out += & $s.Prompt
    $out += __Luna-Osc 'B'
    $s.LastId = if ($last) { $last.Id } else { 0 }
    $out
}

if (Get-Command PSConsoleHostReadLine -ErrorAction SilentlyContinue) {
    $Global:__LunaState.ReadLine = $function:PSConsoleHostReadLine
    function Global:PSConsoleHostReadLine {
        $line = & $Global:__LunaState.ReadLine
        [Console]::Write((__Luna-Osc "E;$(__Luna-Escape $line)") + (__Luna-Osc 'C'))
        $line
    }
}
