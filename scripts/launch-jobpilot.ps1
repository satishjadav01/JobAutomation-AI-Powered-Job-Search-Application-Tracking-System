$ErrorActionPreference = "SilentlyContinue"

$AppUrl = "https://job-automation-ai-powered-job-searc.vercel.app/dashboard"
$Chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$Edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

if (Test-Path $Chrome) {
  Start-Process -FilePath $Chrome -ArgumentList "--app=$AppUrl"
} elseif (Test-Path $Edge) {
  Start-Process -FilePath $Edge -ArgumentList "--app=$AppUrl"
} else {
  Start-Process $AppUrl
}
