@echo off
setlocal
set "PATH=E:\autofix-cli\.venv\Scripts;%PATH%"
cd /d "%~dp0"
"E:\autofix-cli\.venv\Scripts\python.exe" -m autofix %*
