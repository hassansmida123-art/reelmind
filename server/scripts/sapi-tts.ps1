<#
  Offline text-to-speech using the Windows Speech API.
  Free, no key, no network. Used as the development voice provider so
  ElevenLabs credits are not spent on test renders.

  Usage:
    powershell -NoProfile -ExecutionPolicy Bypass -File sapi-tts.ps1 `
      -TextFile in.txt -OutFile out.wav -Lang en -Rate 0
#>
param(
  [Parameter(Mandatory = $true)][string]$TextFile,
  [Parameter(Mandatory = $true)][string]$OutFile,
  [string]$Lang = 'en',
  [ValidateSet('Male', 'Female')][string]$Gender = 'Female',
  [int]$Rate = 0
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Speech

$text = [System.IO.File]::ReadAllText($TextFile, [System.Text.Encoding]::UTF8)
if ([string]::IsNullOrWhiteSpace($text)) { throw 'TextFile is empty' }

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

# Prefer a voice in the requested language AND gender, then any voice in the
# language. Many Windows installs ship only female voices, so a male request
# can still come out female here; ElevenLabs is where the choice is reliable.
$inLang = $synth.GetInstalledVoices() |
  Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $Lang }
$match = $inLang | Where-Object { "$($_.VoiceInfo.Gender)" -eq $Gender } | Select-Object -First 1
if (-not $match) { $match = $inLang | Select-Object -First 1 }

if ($match) { $synth.SelectVoice($match.VoiceInfo.Name) }

$synth.Rate = $Rate
$synth.SetOutputToWaveFile($OutFile)
$synth.Speak($text)
$synth.SetOutputToNull()
$synth.Dispose()

if (-not (Test-Path $OutFile)) { throw "no output written to $OutFile" }
Write-Output "ok"
