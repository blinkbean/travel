# AI 城市页渲染 `/city/<slug>/`

## 目的

`city.html` 是静态壳，正文和线路由 `js/city.js` 在浏览器里请求 Strapi API 后渲染。不执行 JS 的 AI 爬虫（GPTBot、ClaudeBot、PerplexityBot、OAI-SearchBot 等）只能看到占位符。

本服务为 AI 爬虫提供独立的干净 URL：

```
https://worldtravelgo.cn/city/beijing/
https://worldtravelgo.cn/city/xian/
...
```

**现有 `/city.html?slug=...` 完全不动**：普通用户继续走静态页 + JS，Cloudflare 现有的 HTML 缓存规则也继续只作用于这个 URL。

## 为什么不用 UA 分流

最初方案是让 nginx 按 UA 把 `/city.html` 请求转发到渲染服务。实测 Cloudflare 的 HTML 缓存规则会覆盖源站 `Cache-Control`：

- 普通 UA 请求 `/city.html`：`cf-cache-status: HIT`
- bot UA 请求同一个 URL：也是 `HIT`

这意味着 bot 渲染结果可能按 URL 缓存 300 秒，再返回给普通用户。为满足“不影响用户访问”，改为独立路径 `/city/<slug>/`：

- 该路径不在 Cloudflare 的 HTML 缓存规则里；
- 实测 `cf-cache-status: DYNAMIC`；
- 渲染服务返回 `Cache-Control: private, no-store`；
- 不会污染用户 URL 的缓存。

## 安全约束

- 服务只监听 `127.0.0.1:1338`，不暴露公网。
- `/city/<slug>/` 由 nginx `location ^~ /city/` 反向代理到本服务。
- 每次请求实时读取 Strapi API（生产 `API_BASE=http://127.0.0.1:1337`），后台发布后下一次抓取即可见，不依赖重新部署。
- API 失败时自动使用 `js/city.js` 里的静态兜底数据。
- 模板或渲染异常时返回原始 `city.html`。
- 渲染服务不可用时 nginx 返回 503 + `Retry-After: 300`，不影响任何现有 URL。
- 不改现有前端 JS、CSS、`/city.html` 或 Strapi 数据模型。
- Googlebot / Bingbot 在 `robots.txt` 中被禁止抓取 `/city/`，避免与传统 URL 重复；AI 爬虫通过 `robots.txt` 的 `User-agent: *` 允许。
- `/city/` 页面移除了 `city.js` 和语言切换器，避免 JS 按 `?slug` 把城市重渲染成北京；页面由服务端完整输出。

## 文件

- `scripts/bot-render-server.mjs`：渲染服务。
- `scripts/travel-bot-render.service`：systemd unit（生产使用 `/usr/bin/node`，v18.20.4）。
- `scripts/nginx.bot-render.snippet.conf`：nginx 配置片段（`nginx.server.conf` 本机被 git exclude）。
- `scripts/generate-sitemap.mjs`：sitemap 同时输出 `/city.html?slug=...` 和 `/city/<slug>/`。
- `robots.txt`：Googlebot/Bingbot 禁止 `/city/`。
- `llms.txt`：AI 可读的站点索引。
- `scripts/BOT-RENDER.md`：本文件。

## 本地验证

```bash
# 启动渲染服务（本地测试可指向线上 API）
API_BASE=https://worldtravelgo.cn PORT=1338 \
  node scripts/bot-render-server.mjs

# AI 路径
curl -sS 'http://127.0.0.1:1338/city/beijing/' | grep -o '<h1[^>]*>[^<]*'

# 现有用户 URL 仍然是静态壳
curl -sS 'http://127.0.0.1:1338/city.html?slug=beijing' | grep -c '城市名称'

# 健康检查
curl http://127.0.0.1:1338/health
```

已验证（2026-12-11）：

- `/city/beijing/`、`/city/shanghai/` 走 API，返回完整西语正文、线路卡片、canonical、`TouristDestination` / `BreadcrumbList` / `ItemList` JSON-LD。
- 其他暂时没有绑定 CMS 线路的城市（如 Xi'an）自动使用前端静态兜底数据。
- `/city.html?slug=...` 对普通 UA 和 GPTBot 都仍是原静态壳。
- 渲染服务停止时 `/city/<slug>/` 返回 503 + `Retry-After`，不影响用户 URL。
- 用 mock API 修改数据后，下一次请求立即读到新数据，不需要重启或重新部署。

## 生产部署（2026-12-11 已完成）

1. 前端静态文件：`./deploy-safe.sh`（不更新 nginx）。
2. 渲染服务文件不在 `deploy-safe.sh` 的同步范围内（脚本排除 `scripts/`），需单独复制：

   ```bash
   scp scripts/bot-render-server.mjs scripts/travel-bot-render.service \
     suhang@1.12.43.208:/tmp/
   ssh suhang@1.12.43.208 '
     sudo mkdir -p /var/www/travel/scripts
     sudo cp /tmp/bot-render-server.mjs /var/www/travel/scripts/
     sudo cp /tmp/travel-bot-render.service /etc/systemd/system/
     sudo chmod 644 /var/www/travel/scripts/bot-render-server.mjs \
       /etc/systemd/system/travel-bot-render.service
     sudo systemctl daemon-reload
     sudo systemctl enable --now travel-bot-render
   '
   ```

3. nginx：

   ```bash
   ./deploy-safe.sh --with-nginx ./nginx.server.conf
   ```

4. 验证：

   ```bash
   curl -sSI https://worldtravelgo.cn/city/beijing/   # 200, cf-cache-status: DYNAMIC
   curl -sS  https://worldtravelgo.cn/city/beijing/   # Pekín + circuitos
   curl -sSI 'https://worldtravelgo.cn/city.html?slug=beijing' # 用户 URL 未变
   ```

## 回滚

```bash
sudo systemctl disable --now travel-bot-render
# 恢复 nginx 备份（deploy-safe.sh 部署前备份到 /var/backups/travel/）
sudo systemctl reload nginx
```

回滚后 `/city/<slug>/` 消失，现有 `/city.html`、博客和用户链路没有任何变化。

## 后续扩展

- `tour.html`：为每条线路生成 `/tour/<id>/` 或 `/tour/<slug>/`，输出完整行程、价格、`TouristTrip` / `Offer` JSON-LD。
- `destination.html`：先修 CMS 里 destination 的西语 `content`（目前中文）和 `name`（目前英文）。
- 首页：把 tours / destinations / reviews 的初始卡片写进 HTML。
- 监控：观察 GPTBot/ClaudeBot/PerplexityBot 是否开始抓取 `/city/`，以及 GSC/Bing 是否出现 `/city/` 的重复内容警告。
