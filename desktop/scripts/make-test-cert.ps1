<#
.SYNOPSIS
  Creates a self-signed code-signing certificate for testing the ResumeForge AI MSIX locally.

.DESCRIPTION
  The Microsoft Store signs Store submissions itself, so the Store build stays unsigned.
  To install the .msix on your own PC before submitting, sign a test copy with this
  certificate. Its Subject must equal appx.publisher in desktop/electron-builder.yml,
  otherwise Windows refuses to install the package.

  Nothing is hard-coded: the publisher is read from electron-builder.yml and you choose the
  password. The .pfx is written outside the repository by default.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File desktop\scripts\make-test-cert.ps1
#>
param(
  [string]$Publisher,
  [string]$OutFile = (Join-Path $env:USERPROFILE 'ResumeForgeAI-test-cert.pfx')
)
$ErrorActionPreference = 'Stop'

if (-not $Publisher) {
  $yml = Get-Content -Raw (Join-Path $PSScriptRoot '..\electron-builder.yml')
  $m = [regex]::Match($yml, '(?m)^\s*publisher:\s*(.+?)\s*$')
  if (-not $m.Success) { throw 'appx.publisher not found in desktop/electron-builder.yml' }
  $Publisher = $m.Groups[1].Value.Trim("'", '"')
}
if ($Publisher -like '*REPLACE-WITH-*') {
  Write-Warning "appx.publisher is still the placeholder ($Publisher). The certificate will match it, but set the Partner Center value before submitting."
}

$password = Read-Host -AsSecureString 'Password for the .pfx'

$cert = New-SelfSignedCertificate -Type Custom -Subject $Publisher `
  -KeyUsage DigitalSignature -FriendlyName 'ResumeForge AI MSIX test signing' `
  -CertStoreLocation 'Cert:\CurrentUser\My' `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
Export-PfxCertificate -Cert $cert -FilePath $OutFile -Password $password | Out-Null
$cerFile = [IO.Path]::ChangeExtension($OutFile, '.cer')
Export-Certificate -Cert $cert -FilePath $cerFile | Out-Null

Write-Host ''
Write-Host "Certificate: $Publisher (thumbprint $($cert.Thumbprint))"
Write-Host "PFX:         $OutFile"
Write-Host "Public cert: $cerFile"
Write-Host ''
Write-Host '1. Build a signed test copy (same PowerShell window):'
Write-Host "     `$env:CSC_LINK = '$OutFile'"
Write-Host "     `$env:CSC_KEY_PASSWORD = '<the password you just entered>'"
Write-Host '     npm run dist:msix'
Write-Host '     Remove-Item Env:CSC_LINK, Env:CSC_KEY_PASSWORD   # the Store build must stay unsigned'
Write-Host ''
Write-Host '2. Trust the certificate (elevated PowerShell, once per PC):'
Write-Host "     Import-Certificate -FilePath '$cerFile' -CertStoreLocation Cert:\LocalMachine\TrustedPeople"
Write-Host ''
Write-Host '3. Install / uninstall:'
Write-Host '     Add-AppxPackage -Path desktop\release\ResumeForgeAI-<version>.msix'
Write-Host '     Get-AppxPackage *ResumeForge* | Remove-AppxPackage'
Write-Host ''
Write-Host 'Delete the certificate when done: Cert:\CurrentUser\My and Cert:\LocalMachine\TrustedPeople.'
