@echo off
setlocal
title Registrazione Ospiti - avvio automatico

rem Attiva o disattiva l'avvio del programma all'accensione del computer.
rem
rem Si usa la cartella Esecuzione automatica dell'utente e non un'attivita'
rem pianificata: non richiede diritti di amministratore e si annulla
rem cancellando un file, quindi resta una modifica facile da capire e da
rem revocare.

set "CARTELLA=%~dp0"
set "AUTOSTART=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SCORCIATOIA=%AUTOSTART%\Registrazione Ospiti B&B.lnk"

echo ============================================================
echo   Avvio automatico all'accensione
echo ============================================================
echo.

if exist "%SCORCIATOIA%" (
  echo Stato attuale: ATTIVO
  echo.
  choice /c SN /m "Vuoi DISATTIVARLO"
  if errorlevel 2 goto :fine
  del "%SCORCIATOIA%" >nul 2>&1
  if exist "%SCORCIATOIA%" (
    echo Non e' stato possibile rimuoverlo.
  ) else (
    echo Avvio automatico disattivato.
  )
  goto :fine
)

echo Stato attuale: NON attivo
echo.
choice /c SN /m "Vuoi ATTIVARLO"
if errorlevel 2 goto :fine

rem Si punta al pannello, non ad Avvia.cmd: il pannello avvia il server da solo
rem tenendolo nascosto, e resta aperto come punto di partenza della giornata.
rem Nessuna finestra nera e nessuna pagina del browser che compare da sola.
rem Tutto su una riga: la continuazione con ^ davanti a un argomento fra
rem virgolette e' una fonte classica di errori difficili da diagnosticare.
powershell -NoProfile -Command "$w = New-Object -ComObject WScript.Shell; $s = $w.CreateShortcut('%SCORCIATOIA%'); $s.TargetPath = '%CARTELLA%Pannello.cmd'; $s.WorkingDirectory = '%CARTELLA:~0,-1%'; $s.WindowStyle = 7; $s.Description = 'Avvia il programma di registrazione ospiti del B&B'; $s.IconLocation = 'C:\Program Files\nodejs\node.exe,0'; $s.Save()"

if exist "%SCORCIATOIA%" (
  echo Avvio automatico ATTIVATO.
  echo.
  echo Al prossimo riavvio si aprira' il pannello, che avvia il server
  echo da solo tenendolo nascosto.
) else (
  echo Non e' stato possibile creare la scorciatoia.
)

:fine
echo.
ping -n 5 127.0.0.1 >nul
