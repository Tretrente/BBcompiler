@echo off
setlocal
title Registrazione Ospiti - arresto

rem Ferma il server senza dover cercare la finestra nera fra le altre.
rem Utile anche quando la finestra e' stata ridotta a icona e ci si e' dimenticati
rem che il programma era acceso.

echo ============================================================
echo   Registrazione Ospiti B^&B - arresto
echo ============================================================
echo.

rem Si cerca CHI occupa la porta 3000 e si ferma solo quel processo: chiudere
rem tutti i "node.exe" spegnerebbe anche altri programmi eventualmente in uso.
set "TROVATO="
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:"LISTENING" ^| findstr ":3000"') do (
  set "TROVATO=%%p"
  echo Arresto del programma in corso ^(processo %%p^)...
  taskkill /PID %%p /F >nul 2>&1
)

if not defined TROVATO (
  echo Il programma non risulta avviato: non c'e' niente da fermare.
) else (
  echo Programma fermato.
)

echo.
rem Pausa con ping invece che con timeout: timeout fallisce quando l'input
rem e' rediretto, ad esempio se il file viene lanciato da un altro script.
ping -n 4 127.0.0.1 >nul
