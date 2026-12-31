@echo off
cd /d "%~dp0"
if not exist server.pid (
    echo 未找到运行中的服务进程记录（可能已停止）。
    pause
    exit /b
)
set /p PID=<server.pid
echo 正在停止 PID=%PID% 的本地服务...
taskkill /PID %PID% /F >nul 2>nul
del server.pid >nul 2>nul
echo 已停止。
pause
