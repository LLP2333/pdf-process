# 服务器部署

应用不带登录验证。公开域名后，任何可访问该页面的人都能上传和处理文件。处理私密文档时请在入口设置访问控制。

```text
浏览器 → https://pdf.example.com → Caddy
  → 127.0.0.1:8100 → app:8000（FastAPI）
      ├── /          → /srv/dist 静态页面
      └── /api/*     → 解析、预览、导出 PDF 或 PPTX

/opt/pdf-process/
├── compose.yaml   # 管理单个 app 服务
├── .env           # 本机端口和文件限制
├── uploads/       # 上传原件和页面预览
└── outputs/       # 导出文件
```

## 构建和启动

根目录 Dockerfile 使用 Node 编译前端，只将 dist 复制到 Python 运行镜像。生产依赖来自 `backend/requirements.txt`。本地测试使用 `backend/requirements-test.txt`，包含 pytest 和 httpx。

在源码根目录执行 `docker compose up -d --build --wait`。默认监听 `127.0.0.1:8080`。下例使用 8100，在启动前把以下内容放入部署目录的 `.env`。

```dotenv
PDF_PORT=8100
EXAM_SPLITTER_MAX_UPLOAD_MB=64
EXAM_SPLITTER_MAX_STORAGE_MB=2048
EXAM_SPLITTER_RETENTION=86400
EXAM_SPLITTER_PROTECT_SECONDS=300
```

公网入口的请求上限要大于单文件限制，给表单留出空间。后端默认单进程，文件大小不等于渲染内存，建议用典型页数和分辨率实测。存储软上限覆盖上传和导出目录，超过后按最近使用时间清理保护期外的旧文件。启动和上传会触发清理，默认保留 24 小时，重要结果请及时下载。

### 离线部署

在构建机的源码根目录运行以下命令。按目标 CPU 选择 `linux/amd64` 或 `linux/arm64`。

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose build
docker save -o images.tar pdf-process:latest
```

将 `images.tar`、`compose.yaml` 放入服务器部署目录，填写本机 `.env`，然后执行：

```bash
docker load -i images.tar
docker compose config --quiet
docker compose up -d --no-build --pull never --wait
curl -fsS http://127.0.0.1:8100/api/health
```

## 独立 Caddy

将域名解析到入口服务器。Caddy 直接运行在同一宿主机或在 Linux 上使用 `network_mode: host`。在现有 Caddyfile 中加入以下站点。如果主配置已包含 `import sites/*.caddy`，可单独存为 `sites/pdf-process.caddy`。

```caddyfile
pdf.example.com {
    request_body {
        max_size 80MiB
    }
    reverse_proxy 127.0.0.1:8100
}
```

在入口项目目录执行以下命令。页面与 API 共用同一个上游。

```bash
docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile &&
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
curl -fsS https://pdf.example.com/api/health
```

## 旧版双容器升级

先备份部署配置和数据，准备新镜像。用原 Compose 文件执行 `docker compose down`，保留挂载目录和旧镜像。换入新的 compose.yaml，移除旧覆盖文件中的 frontend、backend 配置，按需给 app 设置内存上限。保留 PDF_PORT 和文件限制，在入口配置请求大小上限。按上面的离线部署步骤启动并验收。确认后只清理未被其他容器使用的旧镜像。

## 迁移与验收

1. 先准备好目标架构的镜像，核对源端实际挂载路径和文件保留参数。等正在导出的任务结束，在源项目目录执行 `docker compose stop`。
2. 保留原始副本，复制 `uploads/` 和 `outputs/`，保留时间戳和权限，在首次启动前核对文件校验和。过期文件可能在启动时被清理。浏览器内未导出的选框不会随目录迁移。
3. 启动目标实例，确认健康接口返回 `{"status":"ok"}`。用无敏感信息的 PDF 验证上传、页图、框选预览和两种导出。
4. 日常在应用目录执行 `docker compose stop` 和 `docker compose up -d`，无需停止 Caddy。回退前先停目标端并保留新增文件，再恢复原实例和原路由。
