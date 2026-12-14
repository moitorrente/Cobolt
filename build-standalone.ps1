<#
.SYNOPSIS
  Empaqueta Cobolt completo en un unico fichero HTML autonomo hipercomprimido (cobolt-standalone.html).
.DESCRIPTION
  Lee index.html para respetar automaticamente el orden de CSS y scripts, minifica HTML/CSS/JS
  de forma segura, embebe icon.svg como data URI, comprime todo en un bloque GZip + Base64
  y genera cobolt-standalone.html autodescomprimible mediante DecompressionStream('gzip').
#>
$ErrorActionPreference = 'Stop'

$Root = $PSScriptRoot
$IndexPath = Join-Path $Root 'index.html'
$IconPath = Join-Path $Root 'icon.svg'
$OutPath = Join-Path $Root 'cobolt-standalone.html'

if (-not (Test-Path $IndexPath)) { throw "No se encontro index.html en $Root" }
if (-not (Test-Path $IconPath)) { throw "No se encontro icon.svg en $Root" }

$MinifierCode = @'
using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

public static class CoboltMinifier
{
    private static readonly HashSet<string> RegexPrevKeywords = new HashSet<string>(StringComparer.Ordinal)
    {
        "return", "throw", "case", "delete", "void", "typeof", "in",
        "instanceof", "new", "else", "do", "yield", "await", "of"
    };

    public static string MinifyCss(string src)
    {
        if (string.IsNullOrEmpty(src)) return "";
        var sb = new StringBuilder(src.Length);
        int n = src.Length;
        char quote = '\0';
        bool inComment = false;
        bool pendingSpace = false;

        for (int i = 0; i < n; i++)
        {
            char c = src[i];
            if (inComment)
            {
                if (c == '*' && i + 1 < n && src[i + 1] == '/')
                {
                    inComment = false;
                    i++;
                }
                continue;
            }
            if (quote != '\0')
            {
                sb.Append(c);
                if (c == '\\' && i + 1 < n)
                {
                    sb.Append(src[++i]);
                }
                else if (c == quote)
                {
                    quote = '\0';
                }
                continue;
            }
            if (c == '/' && i + 1 < n && src[i + 1] == '*')
            {
                inComment = true;
                i++;
                continue;
            }
            if (c == '\'' || c == '"')
            {
                if (pendingSpace && sb.Length > 0)
                {
                    char last = sb[sb.Length - 1];
                    if (last != '{' && last != '}' && last != ';' && last != ',' && last != ':')
                        sb.Append(' ');
                }
                pendingSpace = false;
                quote = c;
                sb.Append(c);
                continue;
            }
            if (char.IsWhiteSpace(c))
            {
                pendingSpace = true;
                continue;
            }
            if (c == '{' || c == '}' || c == ';' || c == ',')
            {
                pendingSpace = false;
                // Trim optional trailing semicolon right before '}'
                if (c == '}' && sb.Length > 0 && sb[sb.Length - 1] == ';')
                {
                    sb.Length--;
                }
                if (sb.Length > 0 && sb[sb.Length - 1] == ' ' && (c == '{' || c == '}' || c == ';' || c == ','))
                {
                    sb.Length--;
                }
                sb.Append(c);
                continue;
            }
            if (c == ':')
            {
                // Keep leading space if selector pseudo-class follows space (e.g. ".foo :hover")
                if (pendingSpace && sb.Length > 0)
                {
                    char prev = sb[sb.Length - 1];
                    if (prev != '{' && prev != ';' && prev != '}' && prev != ',')
                        sb.Append(' ');
                }
                pendingSpace = false;
                sb.Append(c);
                continue;
            }
            if (pendingSpace && sb.Length > 0)
            {
                char last = sb[sb.Length - 1];
                if (last != '{' && last != '}' && last != ';' && last != ',' && last != ':')
                {
                    sb.Append(' ');
                }
            }
            pendingSpace = false;
            sb.Append(c);
        }
        return sb.ToString().Trim();
    }

    public static string MinifyHtml(string html)
    {
        if (string.IsNullOrEmpty(html)) return "";
        string noComments = Regex.Replace(html, "<!--.*?-->", "", RegexOptions.Singleline);
        string compactTags = Regex.Replace(noComments, @">\s+<", "><");
        string collapsedWs = Regex.Replace(compactTags, @"\s{2,}", " ");
        return collapsedWs.Trim();
    }

    public static string MinifyJs(string src)
    {
        if (string.IsNullOrEmpty(src)) return "";
        var stripped = new StringBuilder(src.Length);
        int n = src.Length;
        int i = 0;

        char prevSigChar = ';';
        string prevWord = "";

        while (i < n)
        {
            char c = src[i];

            // String or Template literal
            if (c == '\'' || c == '"' || c == '`')
            {
                char q = c;
                stripped.Append(c);
                i++;
                int braceDepth = 0;
                while (i < n)
                {
                    char sc = src[i];
                    stripped.Append(sc);
                    if (sc == '\\' && i + 1 < n)
                    {
                        stripped.Append(src[++i]);
                        i++;
                        continue;
                    }
                    if (q == '`' && sc == '$' && i + 1 < n && src[i + 1] == '{')
                    {
                        stripped.Append(src[++i]);
                        braceDepth++;
                        i++;
                        continue;
                    }
                    if (q == '`' && braceDepth > 0)
                    {
                        if (sc == '{') braceDepth++;
                        else if (sc == '}') braceDepth--;
                        i++;
                        continue;
                    }
                    if (sc == q)
                    {
                        i++;
                        break;
                    }
                    i++;
                }
                prevSigChar = q;
                prevWord = "";
                continue;
            }

            // Line comment //
            if (c == '/' && i + 1 < n && src[i + 1] == '/')
            {
                i += 2;
                while (i < n && src[i] != '\n' && src[i] != '\r') i++;
                continue;
            }

            // Block comment /* ... */
            if (c == '/' && i + 1 < n && src[i + 1] == '*')
            {
                bool hasNl = false;
                i += 2;
                while (i < n)
                {
                    if (src[i] == '\n') hasNl = true;
                    if (src[i] == '*' && i + 1 < n && src[i + 1] == '/')
                    {
                        i += 2;
                        break;
                    }
                    i++;
                }
                stripped.Append(hasNl ? '\n' : ' ');
                continue;
            }

            // Regex literal vs division operator
            if (c == '/')
            {
                bool canBeRegex = false;
                if (prevWord.Length > 0)
                {
                    canBeRegex = RegexPrevKeywords.Contains(prevWord);
                }
                else
                {
                    canBeRegex = (
                        prevSigChar == '(' || prevSigChar == '[' || prevSigChar == '{' ||
                        prevSigChar == ',' || prevSigChar == ';' || prevSigChar == ':' ||
                        prevSigChar == '?' || prevSigChar == '=' || prevSigChar == '!' ||
                        prevSigChar == '&' || prevSigChar == '|' || prevSigChar == '^' ||
                        prevSigChar == '~' || prevSigChar == '+' || prevSigChar == '-' ||
                        prevSigChar == '*' || prevSigChar == '/' || prevSigChar == '%' ||
                        prevSigChar == '<' || prevSigChar == '>' || prevSigChar == '\n'
                    );
                }

                if (canBeRegex)
                {
                    stripped.Append('/');
                    i++;
                    bool inClass = false;
                    while (i < n)
                    {
                        char rc = src[i];
                        stripped.Append(rc);
                        if (rc == '\\' && i + 1 < n)
                        {
                            stripped.Append(src[++i]);
                            i++;
                            continue;
                        }
                        if (rc == '[') inClass = true;
                        else if (rc == ']') inClass = false;
                        else if (rc == '/' && !inClass)
                        {
                            i++;
                            break;
                        }
                        else if (rc == '\n' || rc == '\r')
                        {
                            i++;
                            break;
                        }
                        i++;
                    }
                    while (i < n && char.IsLetter(src[i]))
                    {
                        stripped.Append(src[i++]);
                    }
                    prevSigChar = '/';
                    prevWord = "";
                    continue;
                }
            }

            if (char.IsLetterOrDigit(c) || c == '_' || c == '$')
            {
                int start = i;
                while (i < n && (char.IsLetterOrDigit(src[i]) || src[i] == '_' || src[i] == '$')) i++;
                string w = src.Substring(start, i - start);
                stripped.Append(w);
                prevWord = w;
                prevSigChar = w[w.Length - 1];
                continue;
            }

            if (c == '\r')
            {
                i++;
                continue;
            }

            stripped.Append(c);
            if (!char.IsWhiteSpace(c))
            {
                prevSigChar = c;
                prevWord = "";
            }
            else if (c == '\n')
            {
                // Preserve ASI safety unless preceded by clear continuation punctuation
                if (prevSigChar != ',' && prevSigChar != '{' && prevSigChar != '(' && prevSigChar != '[' && prevSigChar != ';' && prevSigChar != ':' && prevSigChar != '=' && prevSigChar != '+' && prevSigChar != '?' && prevSigChar != '&' && prevSigChar != '|')
                {
                    // Keep prevSigChar untouched for operators; newline handled line-by-line below
                }
            }
            i++;
        }

        // Trim indentation and blank lines while preserving line breaks for 100% ASI safety
        string[] lines = stripped.ToString().Split('\n');
        var outSb = new StringBuilder(stripped.Length);
        foreach (string rawLine in lines)
        {
            string trimmed = rawLine.Trim();
            if (trimmed.Length == 0) continue;
            if (outSb.Length > 0) outSb.Append('\n');
            outSb.Append(trimmed);
        }
        return outSb.ToString();
    }
}
'@

Add-Type -TypeDefinition $MinifierCode -Language CSharp

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$indexHtml = [System.IO.File]::ReadAllText($IndexPath, $utf8NoBom)

# Inline SVG icon as data URI
$svgRaw = [System.IO.File]::ReadAllText($IconPath, $utf8NoBom)
$svgMin = [CoboltMinifier]::MinifyHtml($svgRaw)
$svgB64 = [Convert]::ToBase64String($utf8NoBom.GetBytes($svgMin))
$svgDataUri = "data:image/svg+xml;base64,$svgB64"

# Discover CSS & JS files in exact <head>/<body> order from index.html
$cssRelPaths = [regex]::Matches($indexHtml, '<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"') |
    ForEach-Object { $_.Groups[1].Value -replace '^\./', '' }

$jsRelPaths = [regex]::Matches($indexHtml, '<script[^>]+src="([^"]+)"') |
    ForEach-Object { $_.Groups[1].Value -replace '^\./', '' }

if ($cssRelPaths.Count -eq 0 -or $jsRelPaths.Count -eq 0) {
    throw 'No se pudieron extraer las hojas CSS o scripts JS desde index.html'
}

$rawBytesTotal = $utf8NoBom.GetByteCount($indexHtml) + (Get-Item $IconPath).Length

$cssParts = New-Object System.Collections.Generic.List[string]
foreach ($rel in $cssRelPaths) {
    $full = Join-Path $Root ($rel -replace '/', '\')
    if (-not (Test-Path $full)) { throw "Falta CSS: $full" }
    $txt = [System.IO.File]::ReadAllText($full, $utf8NoBom)
    $rawBytesTotal += $utf8NoBom.GetByteCount($txt)
    $cssParts.Add([CoboltMinifier]::MinifyCss($txt))
}
$allCss = [string]::Join('', $cssParts)

$jsParts = New-Object System.Collections.Generic.List[string]
foreach ($rel in $jsRelPaths) {
    $full = Join-Path $Root ($rel -replace '/', '\')
    if (-not (Test-Path $full)) { throw "Falta JS: $full" }
    $txt = [System.IO.File]::ReadAllText($full, $utf8NoBom)
    $rawBytesTotal += $utf8NoBom.GetByteCount($txt)
    $jsParts.Add([CoboltMinifier]::MinifyJs($txt))
}
$allJs = [string]::Join(";`n", $jsParts)

# Extract <body> inner HTML without external <script> tags, replacing ./icon.svg
$bodyMatch = [regex]::Match($indexHtml, '(?s)<body[^>]*>(.*)</body>')
if (-not $bodyMatch.Success) { throw 'No se encontro <body> en index.html' }
$bodyHtml = $bodyMatch.Groups[1].Value
$bodyHtml = [regex]::Replace($bodyHtml, '(?s)<script\b[^>]*>.*?</script>', '')
$bodyHtml = $bodyHtml.Replace('./icon.svg', $svgDataUri)
$bodyMin = [CoboltMinifier]::MinifyHtml($bodyHtml)

$sep = [char]0x001E
if ($allCss.IndexOf($sep) -ne -1 -or $bodyMin.IndexOf($sep) -ne -1 -or $allJs.IndexOf($sep) -ne -1) {
    throw 'El separador interno aparecio en el contenido fuente.'
}

$bundleText = $allCss + $sep + $bodyMin + $sep + $allJs
$bundleBytes = $utf8NoBom.GetBytes($bundleText)

# Compress combined bundle with GZip Optimal
$ms = New-Object System.IO.MemoryStream
$gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionLevel]::Optimal, $true)
$gz.Write($bundleBytes, 0, $bundleBytes.Length)
$gz.Close()
$gzipBytes = $ms.ToArray()
$gzipB64 = [Convert]::ToBase64String($gzipBytes)

# Build self-extracting standalone HTML wrapper
$wrapperHtml = @"
<!DOCTYPE html>
<html lang="es" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Cobolt — IDE web minimalista para IBM Enterprise COBOL y Oracle Pro*COBOL">
<meta name="theme-color" content="#0d1117">
<title>Cobolt — IDE COBOL</title>
<link rel="icon" type="image/svg+xml" href="$svgDataUri">
<style>html,body{margin:0;height:100%;background:#0d1117;color:#e6edf3;font-family:system-ui,-apple-system,sans-serif}.boot-msg{height:100%;display:flex;align-items:center;justify-content:center;font-size:13px;opacity:.75}</style>
</head>
<body>
<div class="boot-msg">Descomprimiendo Cobolt…</div>
<noscript><div class="boot-msg">Activa JavaScript para ejecutar Cobolt.</div></noscript>
<script>
(async function(){
const B="$gzipB64";
try{
const bin=atob(B),u=new Uint8Array(bin.length);
for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
if(typeof DecompressionStream==="undefined")throw new Error("Tu navegador no soporta DecompressionStream (requiere Chrome/Edge 80+, Firefox 113+ o Safari 16.4+).");
const txt=await new Response(new Response(u).body.pipeThrough(new DecompressionStream("gzip"))).text();
const p=txt.split("\x1e");
const st=document.createElement("style");st.textContent=p[0];document.head.appendChild(st);
document.body.innerHTML=p[1];
window.__COBOLT_STANDALONE__=true;
const sc=document.createElement("script");sc.textContent=p[2];document.body.appendChild(sc);
}catch(e){document.body.innerHTML='<div class="boot-msg">Error al iniciar Cobolt: '+String(e&&e.message||e)+"</div>";}
})();
</script>
</body>
</html>
"@

[System.IO.File]::WriteAllText($OutPath, $wrapperHtml, $utf8NoBom)
$outBytes = (Get-Item $OutPath).Length
$ratio = [math]::Round((1 - ($outBytes / $rawBytesTotal)) * 100, 1)

Write-Output "=== Cobolt Standalone Generado ==="
Write-Output ("Archivo salida : {0}" -f $OutPath)
Write-Output ("Recursos       : 1 HTML + 1 SVG + {0} CSS + {1} JS" -f $cssRelPaths.Count, $jsRelPaths.Count)
Write-Output ("Original bruto : {0:N0} B ({1:N1} KB)" -f $rawBytesTotal, ($rawBytesTotal / 1024))
Write-Output ("Minificado     : {0:N0} B ({1:N1} KB)" -f $bundleBytes.Length, ($bundleBytes.Length / 1024))
Write-Output ("GZip binario   : {0:N0} B ({1:N1} KB)" -f $gzipBytes.Length, ($gzipBytes.Length / 1024))
Write-Output ("HTML final     : {0:N0} B ({1:N1} KB) — {2}% menor que el original" -f $outBytes, ($outBytes / 1024), $ratio)
