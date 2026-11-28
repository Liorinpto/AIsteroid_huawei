@echo off
if "%DEVECO_HOME%"=="" (
  echo Set DEVECO_HOME to your DevEco Studio installation, or build in the IDE.
  exit /b 1
)
"%DEVECO_HOME%\tools\node\node.exe" "%DEVECO_HOME%\tools\hvigor\bin\hvigorw.js" %*
