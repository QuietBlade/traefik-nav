# TraefikNav

轻量级 Docker + Traefik 自动扫描导航页。后端通过原生 Unix Socket 直接读取 `docker.sock` 解析容器的 Traefik Host 规则，并支持挂载兼容 [Homepage Bookmarks](https://gethomepage.dev/configs/bookmarks/) 格式的 `/data/bookmarks.yml` 自定义书签。无数据库、无图标外链请求，极简终端风格并跟随浏览器自动切换亮暗主题。

项目根目录已包含 `Dockerfile` 与 `docker-compose.yml`，可直接构建并以 Docker 容器运行。

---

## 快速部署

镜像地址：`ghcr.io/quietblade/traefik-nav:latest`

### 方式一：使用 Docker Compose（推荐）

1. 按需编辑当前目录下的 `bookmarks.yml`（如果不需要自定义书签，可以删除对应的挂载行，程序在 `/data/bookmarks.yml` 不存在时会自动忽略）。
2. 启动服务：

```bash
docker compose up -d
```

3. 访问 `http://你的服务器IP:3000`。

示例 `docker-compose.yml`：

```yaml
services:
  traefiknav:
    image: ghcr.io/quietblade/traefik-nav:latest
    container_name: traefiknav
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      TZ: Asia/Shanghai
    # 其他环境变量均有默认值；如需自定义，请参考下方「环境变量」说明
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - ./bookmarks.yml:/data/bookmarks.yml:ro
      - ./icons:/data/icons
```

### 方式二：使用 `docker run`

```bash
docker pull ghcr.io/quietblade/traefik-nav:latest

docker run -d \
  --name traefiknav \
  --restart unless-stopped \
  -p 3000:3000 \
  -e TZ=Asia/Shanghai \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v "$(pwd)/bookmarks.yml:/data/bookmarks.yml:ro" \
  -v "$(pwd)/icons:/data/icons" \
  ghcr.io/quietblade/traefik-nav:latest
```

如果不需要自定义书签，去掉 `-v "$(pwd)/bookmarks.yml:/data/bookmarks.yml:ro"` 即可。

### 方式三：本地从源码编译构建

```bash
# 构建镜像
docker build -t traefiknav:latest .

# 运行容器（含自定义书签）
docker run -d \
  --name traefiknav \
  --restart unless-stopped \
  -p 3000:3000 \
  -e TZ=Asia/Shanghai \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v "$(pwd)/bookmarks.yml:/data/bookmarks.yml:ro" \
  -v "$(pwd)/icons:/data/icons" \
  traefiknav:latest
```

---

## 需要挂载的文件

| 容器内路径 | 宿主机路径示例 | 权限 | 是否必需 | 说明 |
| --- | --- | --- | --- | --- |
| `/var/run/docker.sock` | `/var/run/docker.sock` | 只读 (`ro`) | 是 | 用于实时扫描运行中容器的 Traefik 标签，应用不会执行任何容器写操作 |
| `/data/bookmarks.yml` | `./bookmarks.yml` | 只读 (`ro`) | 否 | 固定读取路径；文件不存在时自动忽略，修改文件后等待页面自动刷新（5 秒）即生效，无需重启容器 |
| `/data/icons` | `./icons` | 读写（或只读） | 否 | 本地图标文件夹，存放用户自行上传的图标与 `homarr-labs/dashboard-icons` 反代理缓存；可用 `ICONS_DIR` 修改路径，若只读挂载则仅读取不写入 |

---

## 环境变量

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 服务监听端口 |
| `TZ` | `UTC` | 容器时区（镜像已内置 `tzdata`），页面右上角/摘要栏实时时间会按此时区以 `yyyy-MM-dd HH:mm:ss` 每秒刷新（如 `Asia/Shanghai`） |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker Engine Unix Socket 文件路径 |
| `DEFAULT_SCHEME` | `https` | 为自动扫描到的 Traefik 域名拼接的默认协议，可选 `https` 或 `http` |
| `DEFAULT_PORT` | 空（不追加端口） | 可选自定义端口（`1`–`65535`），例如设为 `5443` 后会自动生成 `https://{host}:5443`（标准端口 `80`/`443` 或域名自带端口时不会重复拼接） |
| `EXCLUDE_SERVICE` | 空（不排除） | 需要排除的 Traefik 路由名，多个用英文逗号分隔，匹配 `traefik.http.routers.{service_name}.rule`（例如 `traefiknav,dashboard`） |
| `DEFAULT_SEARCH` | `google` | 默认搜索引擎，可选 `google`、`bing`、`baidu` |
| `GOOGLE_SEARCH` | `https://www.google.com/search?q={query}` | 自定义 Google 搜索 URL 模板，必须使用 `http://` 或 `https://` 并包含 `{query}` 占位符 |
| `BING_SEARCH` | `https://www.bing.com/search?q={query}` | 自定义 Bing 搜索 URL 模板，规则同上 |
| `BAIDU_SEARCH` | `https://www.baidu.com/s?wd={query}` | 自定义 Baidu 搜索 URL 模板，规则同上 |
| `ICONS_DIR` | `/data/icons` | 本地图标文件夹路径，存放用户上传图标（文件全名引用）与 `dashboard-icons` 缓存 |
| `ICON_SYNC_INTERVAL_HOURS` | `24` | 后端定期增量同步 `homarr-labs/dashboard-icons` 的间隔（小时）；设为 `0` 完全关闭外网反代理与同步（纯离线模式） |

> 书签文件路径已固定为 `/data/bookmarks.yml`，无需通过环境变量配置。

---

## 自定义书签（`/data/bookmarks.yml`）

书签格式兼容 [Homepage Bookmarks](https://gethomepage.dev/configs/bookmarks/)。前端采用只读纯文字展示，支持以下字段：

- `abbr`：可选，简短前缀（最多保留 4 个字符），以纯文字等宽风格显示在名称前。
- `href`：必填，目标链接（仅允许 `http://` 和 `https://` 协议）。
- `description`：可选，描述文本；省略时自动提取 `href` 的主机名显示。
- `icon`：若配置文件中包含该字段会自动忽略，以保证零外部图片请求与加载速度。

示例 `bookmarks.yml`：

```yaml
---
- Developer:
    - GitHub:
        - abbr: GH
        - href: https://github.com/
        - description: Code hosting and repositories
    - Cloudflare:
        - abbr: CF
        - href: https://dash.cloudflare.com/
        - description: DNS, tunnels, and zero trust

- Reference:
    - Traefik Docs:
        - abbr: TR
        - href: https://doc.traefik.io/traefik/
        - description: Router rules and middleware guide
    - MDN Web Docs:
        - abbr: MD
        - href: https://developer.mozilla.org/
```

---

## Traefik 标签识别与自动分组

应用会自动扫描运行中容器上符合 `traefik.http.routers.<name>.rule` 的标签，提取 `Host(...)` 中的域名：

```yaml
services:
  wechat:
    image: your-image
    labels:
      - "traefik.http.routers.wechat.rule=Host(`wechat.example.com`)"
      # 可选：自定义分组（未设置时默认归入 traefik 分组；支持 {number}.{group} 权重排序，前端隐藏数字前缀）
      - "homepage.group=1.测试分组"
      # 可选：自定义显示名称（未设置时默认使用路由名）
      - "homepage.name=微信"
      # 可选：自定义描述（未设置时默认显示域名）
      - "homepage.description=消息通知服务"
      # 可选：自定义跳转链接（仅支持 http:// 或 https://，会覆盖默认协议与端口拼接）
      - "homepage.href=https://baidu.com"
      # 可选：自定义图标（支持本地上传文件全名如 mylogo.png，或 dashboard-icons 名称如 minio）
      - "homepage.icon=wechat.png"
      # 可选：忽略该容器（只要存在 homepage.ignore 标签即忽略，不限取值）
      # - "homepage.ignore=true"
```

- **卡片名称与描述**：默认提取路由名 `<name>` 与域名；配置 `homepage.name` 可覆盖标题，配置 `homepage.description` 可覆盖第二行副标题（未设置 `homepage.href` 时默认跳转 `https://<host>`）。
- **自定义标签说明**：统一使用容器级标签 `homepage.group`、`homepage.name`、`homepage.description`、`homepage.href`、`homepage.icon`、`homepage.ignore`（请勿在 `traefik.http.routers.*` 下添加自定义字段，Traefik Docker Provider 会报 `field not found` 并导致该容器路由解析失败）。`homepage.href` 仅允许 `http://` 或 `https://`，格式非法时会自动回退为 Traefik 域名地址。
- **卡片图标与离线缓存**：浏览器永远只请求同源 `/api/icons/:spec`，**不直连外部 CDN**。仅当容器显式设置了 `homepage.icon` 时才会查找本地 `ICONS_DIR`（未设置或书签直接显示统一的 `Server` / `Globe` 占位图标，零额外请求）。用户上传到 `ICONS_DIR` 的图标直接写**文件全名**引用（如 `mylogo.png`）且永不被远程覆盖；本地未命中且未禁用外网时，后端自动反向代理 `homarr-labs/dashboard-icons` 并原子落盘缓存，无网络或 404 时静默回退占位图标，不影响页面使用。
- **多域名与同域名多路由支持**：支持单条规则内的多个 Host（例如 `Host(\`a.example.com\`, \`b.example.com\`)` 或 `Host(...) || Host(...)`）。同一域名下存在多个路由（如 `aria` 与 `aria-rpc`）时都会保留展示；不含 `Path` / `PathPrefix` 的主路由会优先排在前面，带 `Path` / `PathPrefix` 的规则会自动拼接路径显示（例如 `/jsonrpc`）。
- **跳过规则**：设置了 `traefik.enable=false` 或任意取值 `homepage.ignore` 标签（例如 `homepage.ignore=true`，只要存在该标签即忽略）的容器会被忽略；此外可通过 `EXCLUDE_SERVICE` 环境变量按路由名 `{service_name}` 排除指定服务（例如 `EXCLUDE_SERVICE=traefiknav,aria-rpc`）。
- **分组排序规则**：
  1. **带数字前缀的自定义分组**（如 `1.DBS`、`2.数据库`、`10.Media`）：按数值升序排列，页面不显示数字和点号。`1.` 或 `1. `（点号后为空/空白）直接回退默认组 `traefik`；`1.a.b` 仅剥离首段显示为 `a.b`；`1.traefik`（全小写）不认权重、保持垫底；`1.Traefik`（区分大小写）允许作为独立自定义分组参与排序。
  2. **无数字前缀的自定义分组**：排在有数字分组之后、`traefik` 之前，按 `zh-CN` 拼音与自然字母数字顺序排列（中文拼音组排在英文字母组之前；同名合并区分大小写并取最小数字权重）。
  3. **默认分组 `traefik`**：固定垫底（所有 Docker 服务分组仍排在书签分组之前）。

---

## 快捷操作

- 打开页面后搜索框自动聚焦，可直接输入筛选或搜索。
- 也可随时按 `/` 或 `⌘K` / `Ctrl+K` 重新聚焦搜索框。
- 搜索框内支持切换 `Google`、`Bing`、`Baidu` 搜索引擎；无本地匹配时直接按 `Enter` 搜索，有本地匹配时按 `Shift+Enter`（或 `⌘/Ctrl+Enter`）直接使用所选搜索引擎在新标签页搜索。
- 按 `↑` / `↓` 在匹配入口与网页搜索之间移动选中项，按 `Enter` 在新标签页打开，按 `Esc` 清空或退出搜索。
- 页面每 5 秒自动静默刷新一次数据（标签页切到后台时暂停，切回前台时立即同步）。
- 页面默认跟随浏览器 `prefers-color-scheme` 自动切换白天 / 暗黑模式，也可点击右上角按钮手动切换并记住当前选择。

---

## 安装为 Chrome Web 应用（PWA）

应用已内置 Web App Manifest、Service Worker 与桌面/任务栏图标，支持作为独立窗口（`standalone`，无地址栏）安装运行：

- **安装方式**：在 **HTTPS** 或 `localhost` 环境下用 Chrome / Edge 打开页面后，当浏览器判定可安装时，右上角主题开关左侧会出现一个精简下载图标按钮，点击即可安装；也可使用浏览器地址栏自带的安装图标。
- **离线可用**：Service Worker 会预缓存静态资源，并以 `NetworkFirst`（3 秒超时）策略缓存最近一次 `/api/dashboard` 列表；断网或后端重启期间仍可打开并展示最近一次缓存内容，顶部会提示离线状态，恢复联网后自动重新同步。
- **自动更新**：服务部署新版本后，`sw.js` 与 `manifest.webmanifest` 以 `no-cache` 返回，浏览器会自动拉取更新。

---

## 通过 GitHub Actions 构建并推送到 GHCR

项目已内置 `.github/workflows/docker-publish.yml`，推送代码到 `main` / `master` 分支（或手动在 Actions 页面点击 Run workflow）后会自动构建 `linux/amd64` 与 `linux/arm64` 多架构镜像并推送到 `ghcr.io/quietblade/traefik-nav:latest`（Fork 到自己仓库后会自动推送到对应的 `ghcr.io/<你的用户名>/<仓库名>:latest`，无需额外配置 Secret，直接使用内置 `GITHUB_TOKEN`）。

首次推送前请确认仓库设置：**Settings → Actions → General → Workflow permissions** 选择 **Read and write permissions**。

推送完成后，如希望免登录拉取镜像，在 GitHub 仓库右侧 **Packages** 中进入该镜像，打开 **Package settings → Change visibility** 改为 **Public**，然后即可使用 `docker compose up -d` 或 `docker run` 直接拉取运行。
