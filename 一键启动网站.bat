@echo off
cd /d "%~dp0"
echo ============================================
echo   高项通关打卡网站（本地服务版）启动中...
echo   支持网页内直接阅读教材 PDF（流式加载）
echo   关闭本窗口即可停止网站服务。
echo ============================================
start "" "http://127.0.0.1:8899/"
where py >nul 2>nul
if %errorlevel%==0 (
    py -3 server.py 8899
) else (
    python server.py 8899
)
pause
