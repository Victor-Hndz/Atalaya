# Instala el paquete de dist/store como lo hace la Store, lo prueba con datos temporales y lo quita.
#
#   powershell -ExecutionPolicy Bypass -File dev/store/try.ps1 [-Out dist]
#
# En la CI lo firma con un certificado de usar y tirar y prueba tambien el menu Inicio y el arranque con el equipo. En tu equipo no toca
# certificados: registra la carpeta sin empaquetar, para lo que hace falta el modo de desarrollador de Windows.
param([string]$Out = "$PSScriptRoot\..\..\dist")
$ErrorActionPreference = 'Stop'
$store = Join-Path (Resolve-Path $Out) 'store'
$identity = Get-Content "$PSScriptRoot\identity.json" -Raw | ConvertFrom-Json
$data = Join-Path ([IO.Path]::GetTempPath()) "atalaya-store-$PID"
$url = 'http://127.0.0.1:6457'
$json = @{ ContentType = 'application/json' }
function Assert($what, $ok) { if (-not $ok) { throw "FALLA: $what" }; "ok  $what" }
function Wait-Page($address) {
  for ($i = 0; $i -lt 60; $i++) { try { return Invoke-RestMethod "$address/api/app" } catch { Start-Sleep -Milliseconds 500 } }
  throw "Atalaya no contesta en $address"
}
# La clave de la API esta en la carpeta de datos (app/key.js).
function Get-Key($address) { @{ 'x-atalaya-key' = (Get-Content (Join-Path (Invoke-RestMethod "$address/api/app").dataDir 'key') -Raw).Trim() } }
function Stop-Page($address) { Invoke-RestMethod "$address/api/app/stop" -Method Post -Body '{}' -Headers (Get-Key $address) @json | Out-Null; Start-Sleep 1 }

if (Get-AppxPackage $identity.name) { throw "$($identity.name) ya esta instalada: quitala antes" }
try {
  if ($env:CI) {
    $msix = Get-ChildItem "$store\*.msix"
    $signed = Join-Path ([IO.Path]::GetTempPath()) 'atalaya-signed.msix'
    Copy-Item $msix $signed -Force
    $cert = New-SelfSignedCertificate -Type Custom -Subject $identity.publisher -KeyUsage DigitalSignature -CertStoreLocation Cert:\CurrentUser\My -TextExtension '2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}'
    Export-Certificate -Cert $cert -FilePath "$signed.cer" | Out-Null
    Import-Certificate "$signed.cer" -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
    $signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" | Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1
    & $signtool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $signed
    if ($LASTEXITCODE) { throw 'signtool no ha podido firmar' }
    Add-AppxPackage $signed
  } else { Add-AppxPackage -Register "$store\Atalaya\AppxManifest.xml" }
  $package = Get-AppxPackage $identity.name
  Assert "instalada, $($package.PackageFullName)" ($package.Status -eq 'Ok')

  # Por el alias, que es como llegan el arranque con el equipo y las IA.
  $alias = "$env:LOCALAPPDATA\Microsoft\WindowsApps\atalaya-node.exe"
  & $alias -e "require(process.execPath+'/../../app/launch.js')" -- --no-open --port 6457 --data $data
  $app = Wait-Page $url
  Assert "contesta la $($app.version) con sus datos" ($app.dataDir -eq $data -and "$($app.version).0" -eq $package.Version)
  $key = Get-Key $url
  $setup = Invoke-RestMethod "$url/api/app/setup" -Headers $key
  Assert 'sabe que la actualiza la Store' ($setup.update.kind -eq 'store')
  Invoke-RestMethod "$url/api/boards" -Method Post -Body '{"title":"Tienda"}' -Headers $key @json | Out-Null
  $entry = $setup.ai.config.mcpServers.atalaya
  $env:ATALAYA_URL = $entry.env.ATALAYA_URL
  $answer = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_boards","arguments":{}}}' | & $entry.command $entry.args
  Assert 'una IA ve los tableros con la entrada que se le da' ("$answer" -match 'Tienda')

  if ($env:CI) {
    $state = Invoke-RestMethod "$url/api/app/shortcuts/startup" -Method Put -Body '{"on":true}' -Headers $key @json
    Assert 'crea el arranque con el equipo' ($state.shortcuts.startup -eq 'here')
    Stop-Page $url
    Start-Process (Join-Path ([Environment]::GetFolderPath('Startup')) 'Atalaya.lnk')
    $app = Wait-Page 'http://127.0.0.1:6431'
    Assert 'el arranque con el equipo la abre' ($app.name -eq 'atalaya')
    Stop-Page 'http://127.0.0.1:6431'
    Start-Process "shell:AppsFolder\$($package.PackageFamilyName)!Atalaya"
    $app = Wait-Page 'http://127.0.0.1:6431'
    Assert 'el menu Inicio la abre' ($app.name -eq 'atalaya')
    Stop-Page 'http://127.0.0.1:6431'
  } else { Stop-Page $url }

  Get-AppxPackage $identity.name | Remove-AppxPackage
  Assert 'se desinstala y deja los datos' (-not (Get-AppxPackage $identity.name) -and (Test-Path "$data\boards\*"))
} finally {
  Get-AppxPackage $identity.name | Remove-AppxPackage
  Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue
}
