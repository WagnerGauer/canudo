@echo off
set "W=%SystemRoot%\System32"
%W%\chcp.com 65001 >nul
title {{PASTA}} - abrindo...
color 1F
set "EXE=%~dp0{{PASTA}}\{{EXE}}"
set "LOG=%~dp0COMECE AQUI - registro.txt"
>>"%LOG%" echo ==== %date% %time% - computador %COMPUTERNAME% ====
ver >>"%LOG%" 2>&1

if not exist "%EXE%" (
  >>"%LOG%" echo ERRO: programa nao encontrado no pendrive
  echo.
  echo   Nao encontrei o programa no pendrive.
  echo   A copia pode estar incompleta: crie o pendrive de novo.
  echo.
  pause
  exit /b 1
)

rem quantos processos do programa ja existem (o programa pode estar aberto em outra pasta)
set ANTES=0
for /f %%c in ('%W%\tasklist.exe /fi "imagename eq {{EXE}}" /nh 2^>nul ^| %W%\find.exe /c /i "{{EXE}}"') do set ANTES=%%c
>>"%LOG%" echo processos do programa antes: %ANTES%

echo.
echo   =====================================================
echo     Abrindo o programa da formatura...
echo.
echo     Pode levar ATE 1 MINUTO (o pendrive e lento).
echo     NAO clique de novo. Esta janela fecha sozinha.
echo   =====================================================
echo.
start "" "%EXE%"

set /a N=0
:espera
%W%\timeout.exe /t 2 /nobreak >nul
set /a N+=1
set AGORA=0
for /f %%c in ('%W%\tasklist.exe /fi "imagename eq {{EXE}}" /nh 2^>nul ^| %W%\find.exe /c /i "{{EXE}}"') do set AGORA=%%c
if %AGORA% LEQ %ANTES% (
  if %N% LSS 45 goto espera
  goto falhou
)
rem apareceu: confere se continua aberto depois de alguns segundos
%W%\timeout.exe /t 6 /nobreak >nul
set AGORA=0
for /f %%c in ('%W%\tasklist.exe /fi "imagename eq {{EXE}}" /nh 2^>nul ^| %W%\find.exe /c /i "{{EXE}}"') do set AGORA=%%c
if %AGORA% LEQ %ANTES% goto falhou
>>"%LOG%" echo OK: o programa abriu (em uns %N%x2 segundos)
echo     Pronto! A janela do programa vai aparecer em instantes.
%W%\timeout.exe /t 5 >nul
exit /b 0

:falhou
>>"%LOG%" echo ERRO: o programa nao ficou aberto
echo.
echo   O programa NAO conseguiu abrir neste computador.
echo.
echo   Tente assim:
echo    1. Copie a pasta "{{PASTA}}" do pendrive para a Area de Trabalho.
echo    2. Abra a pasta copiada e de dois cliques em "{{EXE}}".
echo.
echo   Se o Windows mostrar "O Windows protegeu o computador":
echo    clique em "Mais informacoes" e depois em "Executar assim mesmo".
echo.
echo   (Um registro foi salvo no pendrive: "COMECE AQUI - registro.txt")
echo.
pause
exit /b 1
