@echo off
rem Apre il pannello di controllo: una finestra normale di Windows, non una
rem pagina del browser.
rem
rem Il lavoro vero lo fa Pannello.ps1. Questo file serve solo a lanciarlo con
rem doppio clic — i .ps1 per impostazione predefinita si aprono nell'editor
rem invece di eseguirsi — e senza far comparire la console di PowerShell.
rem
rem -ExecutionPolicy Bypass riguarda solo questo avvio: non modifica le
rem impostazioni del computer.

start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0Pannello.ps1"
