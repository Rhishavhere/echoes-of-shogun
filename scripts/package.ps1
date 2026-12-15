param([string]$OutputDir="dist")
$ErrorActionPreference="Stop"
Set-Location "$PSScriptRoot\.."
$release="$PWD\.runtime\Release\Echoes"
$folder="$release\Engine"
$root="$folder\resources\app"
$py="$root\python"
if (!(Test-Path "$folder\Echoes of the Shogun.exe")){
New-Item -ItemType Directory -Force $folder | Out-Null
$zip=Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter electron-v39.2.7-win32-x64.zip | Select-Object -First 1
tar -xf $zip.FullName -C $folder
Rename-Item "$folder\electron.exe" "Echoes of the Shogun.exe"
Remove-Item "$folder\resources\default_app.asar"
}
foreach($dir in @('dist','src\motion','scripts','node_modules','vision\models','python')){New-Item -ItemType Directory -Force "$root\$dir" | Out-Null}
Copy-Item scripts\crest.ico "$root\scripts"
$base=python -c "import sys;print(sys.base_prefix)"
Copy-Item "$base\python.exe","$base\*.dll","$base\LICENSE.txt" $py
function Copy-Tree($from,$to){
robocopy $from $to /R:1 /W:1 /E /XD site-packages __pycache__ test tests idlelib tkinter ensurepip turtledemo /XF *.pyc /NFL /NDL /NJH /NJS /NP | Out-Null
if($LASTEXITCODE -ge 8){throw "Copy failed"}
}
Copy-Tree "$base\Lib" "$py\Lib"
Copy-Tree "$base\DLLs" "$py\DLLs"
Copy-Tree ".runtime\py" "$py\packages"
@('Lib','DLLs','packages','..\vision','.') | Set-Content "$py\python311._pth" -Encoding ascii
Copy-Item vision\*.py "$root\vision"
Copy-Item vision\models\*.xml,vision\models\*.bin,vision\models\model_meta.json "$root\vision\models"
& "$py\python.exe" -B "$root\vision\openvino_worker.py" --bench
if($LASTEXITCODE){throw 'Inference failed'}
foreach($mod in @('node-forge','ws','qrcode-terminal')){Copy-Tree "node_modules\$mod" "$root\node_modules\$mod"}
Copy-Item src\motion\packet.mjs,src\motion\relay-coalescer.mjs "$root\src\motion"
Copy-Item desktop.cjs,phones.mjs,tls.mjs,controller.html $root
Copy-Item "$OutputDir\Shrine-Duel.html" "$root\dist"
'{"name":"echoes-of-the-shogun","productName":"Echoes of the Shogun","version":"1.0.0","main":"desktop.cjs","type":"module"}' | Set-Content "$root\package.json" -Encoding ascii
python scripts/bundle-engine.py
if($LASTEXITCODE){throw "Engine packaging failed"}
$exe="$PWD\$OutputDir\Echoes of the Shogun.exe"
& C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /platform:x64 /win32icon:scripts\crest.ico /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/resource:$PWD\.runtime\engine.zip,engine.zip" "/out:$exe" scripts\Launcher.cs
if($LASTEXITCODE){throw "Launcher build failed"}
if($env:SKIP_ARCHIVE){exit 0}
Compress-Archive -LiteralPath $exe,"$PWD\scripts\PLAY.txt" -DestinationPath "$OutputDir\Echoes-Windows-x64.zip" -CompressionLevel NoCompression -Force
