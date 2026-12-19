# BeeEVAL Main

Unified company website, scenario library and evaluation database.

[更新日志](CHANGELOG.md) covers player releases and related evaluation backend changes.

- `/`: company homepage, HTML reports, membership and contact.
- `/scenes/`: protected scenario library, with the same account in the bottom-left menu.
- `/data/`: protected BeeEVAL data platform, case/video search and benchmarks.
- `/login.html`: unified login, free registration and account centre.
- `/api/`: membership/session/contact broker.
- `/scenes/api/`: private scenario workspace API.
- `/data/api/`: authenticated evaluation API gateway to the existing evaluation service.

## Source layout

`site/` company pages; `scenario-library/` scenario frontend and backend; `data-platform/` database frontend and gateway; `server/` shared membership/contact; `integrations/evaluation/` original account backend extension. Account databases, videos, evaluation records, models, private files and credentials remain outside Git.

## Build and preview

Node 24 and Python 3. Run `npm ci`, `npm --prefix scenario-library ci`, `npm --prefix data-platform ci`, then `npm run build`. The single artifact is `dist/`, containing the root website, `scenes/`, and `data/`. Run `python3 scripts/preview.py` for localhost acceptance at port 8771. Local demo accounts never become production accounts.

## Membership and reports

Production uses the existing BeeEVAL identity API and a Secure HttpOnly shared cookie. Role and membership checks are enforced by the server and nginx, not by a visual badge. `l9livis` is Free after registration. Other reports require eligible membership or an individual sales grant. Free members cannot access scenarios or evaluation data. Purchases are handled by sales; no online checkout is enabled. Reports have browser reading controls and account watermarks, which cannot guarantee protection against screenshots or determined extraction.

## Deployment

See `deploy/unified-site.conf`, `deploy/data.conf` and the three service units. Releases live under `/opt/beeeval-main/releases/`, `current` selects one consolidated release, and `/var/www/beeeval-main` points to its `dist/`. The existing `beeeval-light` and `beescene` systemd unit names are retained for operational compatibility; their source code comes from this repository. Back up nginx, units, account data and scenario SQLite before changing the release. Validate nginx before reload.

Old `/main`, `/main/scenes/library`, `/light` and `/scene` page URLs redirect to canonical addresses. Old website pages are no longer served on the main domain. Other domains and service data remain unchanged.

Self-service registration/profile routes require the paired original account backend integration, see `integrations/evaluation/README.md`. SMTP settings belong in server-owned environment files; never include them in a release archive or Git. Contact messages go only to `beeeval@xailab.cn`.

## Checks

`node tests/unified-auth.mjs`; `node --test tests/contact.mjs`; `python3 tests/free-membership.py`; `npm --prefix data-platform run test:case-search`.


### 芯片评测工作台

主站在首页榜单区和芯片榜单页向管理员提供 `/chip-eval/` 入口。该路径下的页面、静态资源和 API 共用主站服务端的管理员校验。

有私有仓库读取权限的开发者可用 `git submodule update --init chip-platform` 获取主项目锁定的工作台版本。发布包需在站点文档根目录外包含该版本的 `chip-platform/`。线上用 `deploy/beeeval-chip.service` 在回环地址运行，Nginx 路由见 `deploy/unified-site.conf`。工作台的 SQLite 文件位于 `/var/lib/beeeval-chip/workbench.sqlite`，独立于代码发布。首次迁移使用 SQLite Backup API 生成一致的数据库副本。

For production, point `BEEEVAL_REPORT_SOURCE` at the private directory of approved report editions when running `npm run build`. Each released vehicle report has a Chinese (`index.html`), English (`en.html`), and Japanese (`ja.html`) full text. The admin-only white paper is a draft with Chinese and English originals. The build verifies the required editions against `translations/report-editions.json`. Update the private editions and the manifest together when editorial content changes. A build without private originals serves public previews only.
