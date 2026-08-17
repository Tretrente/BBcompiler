@echo off
setlocal
title Registrazione Ospiti - server

rem Avviatore per doppio clic: non serve aprire il terminale ne' digitare comandi.
rem La finestra resta aperta perche' mostra gli indirizzi da usare dal telefono
rem e i messaggi del programma. Chiuderla ferma il server.

rem Si lavora sempre nella cartella di questo file, ovunque venga lanciato.
cd /d "%~dp0"

echo ============================================================
echo   Registrazione Ospiti B^&B - avvio in corso
echo ============================================================
echo.

rem --- Node.js presente? ---
where node >nul 2>&1
if errorlevel 1 (
  echo ERRORE: Node.js non risulta installato su questo computer.
  echo.
  echo Scaricalo da https://nodejs.org ^(versione LTS^) e reinstalla,
  echo poi rilancia questo file.
  echo.
  pause
  exit /b 1
)

rem --- Il programma e' gia' avviato? ---
rem Senza questo controllo un secondo doppio clic fallirebbe con
rem "porta gia' in uso", messaggio incomprensibile per chi lo usa.
netstat -ano | findstr /r /c:"LISTENING" | findstr ":3000" >nul 2>&1
if not errorlevel 1 (
  echo Il programma risulta gia' avviato.
  echo Apro la pagina nel browser...
  powershell -NoProfile -Command "Start-Process 'http://localhost:3000'"
  rem Pausa con ping invece che con timeout: timeout fallisce quando l'input
  rem e' rediretto, ad esempio se il file viene lanciato da un altro script.
  ping -n 4 127.0.0.1 >nul
  exit /b 0
)

rem --- Prima installazione: scarica le dipendenze ---
if not exist "node_modules\" (
  echo Prima installazione: scarico i componenti necessari.
  echo Puo' richiedere un paio di minuti, succede solo la prima volta.
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo ERRORE durante l'installazione dei componenti.
    echo Controlla che il computer sia connesso a Internet e riprova.
    echo.
    pause
    exit /b 1
  )
  echo.
)

rem --- Apre il browser quando il server e' pronto ---
rem Parte in parallelo: il server viene avviato subito dopo e tiene la finestra.
rem Tutto su una riga: la continuazione con ^ dentro un comando con virgolette
rem e' una fonte classica di errori difficili da diagnosticare.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 4; Start-Process 'http://localhost:3000'"

echo Avvio del server. Per FERMARE il programma chiudi questa finestra.
echo.

node server.js

rem Se si arriva qui il server si e' fermato: la pausa evita che la finestra
rem sparisca prima che l'utente possa leggere l'eventuale errore.
echo.
echo Il server si e' fermato.
pause
