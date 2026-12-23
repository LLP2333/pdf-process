"""Docker 入口。先注册 API，再由同一进程提供编译好的页面。"""
from pathlib import Path

from fastapi.staticfiles import StaticFiles

from .main import app

app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent.parent / "dist", html=True), name="frontend")
