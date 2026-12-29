# 广场和诗歌列表曝光

曝光表示卡片在前台列表中持续可见。只统计已同意隐私政策的登录账号。列表复用评论预取的可见性观察器，视口上下各扣除 60 px，卡片面积至少 15% 连续可见 1 秒时记一次。预加载、快速划过、切到其他页面或后台期间不计。列表曝光与详情浏览、周刊浏览量分开。

同一账号、同一栏目、同一帖子在 30 分钟内去重，取首次达标时的位置。位置从 1 开始，双列按原列表顺序编号。本人看到自己的帖子也计入。分析默认原创排序时，只取 `original`，再按账号和帖子关联点赞或收藏。

| 页面 | 栏目 `source` |
| --- | --- |
| 原创 | 默认 `original`，随机 `original_random`，只看自己 `original_own`，关注 `original_following`，关注中指定作者 `original_following_author` |
| 读诗 | 全部 `reading`，指定诗人 `reading_author` |
| 广场 | 默认 `home`，随机 `home_random`，只看普通帖 `home_normal` |
| 关注和讨论 | 关注 `following`，指定作者 `following_author`，讨论 `discussion` |

## 上报与开销

各栏目共用内存队列。满 50 条、首条入队满 2 分钟或应用进入后台时发送非空批次。翻页和切换栏目不触发发送。每批正常调用一次 `recordEventBatch`，写入一份 `view_events` 文档，无需读取帖子、账号或历史记录。网络调用失败最多重试一次，复用批次 ID 覆盖同一文档。

文档的 `kind` 为 `feed_impressions`，`_openid` 标识读者，顶层 `ts` 为服务端写入时间。`impressions` 数组逐条保存 `postId`、`source`、`position` 和客户端达标时间 `ts`（毫秒）。账号注销沿用 `cancelAccount` 对读者记录的清理。

## 查看日报

使用已登录的 CloudBase CLI 和 `cloudbaserc.json` 指定的环境。单独安装 CLI 时，可将 `CLOUDBASE_GLOBAL_ROOT` 指向它所在的 `node_modules`。

```sh
npm run stats:impressions -- 2026-12-22
```

省略日期默认今天。按北京时间的批次写入日查询，每次最多读 100 份批次文档，只在执行命令时读取。输出总曝光次数 `views`、去重账号数 `viewers`、帖子数 `uniquePosts` 和批次数 `batches`，并按栏目、位置和帖子分别统计次数和人数。每组独立去重，跨组人数不可直接相加。

## 发布检查

先部署 `recordEventBatch`，再更新 Android 隐私弹窗链接指向的 H5 政策页和各端客户端。隐私版本为 `2026-12-22:1`。无需新建集合或定时任务。

已有旧版同意记录的账号升级后需重新确认。用户同意前不启动曝光统计。首次安装时，Android 原生隐私弹窗的同意结果仍可同步给应用。

运行 `npm run test:feed-impressions` 验证计时、栏目、账号切换、去重和批量写入。`npm run build:app` 完成后自动检查编译目录。HBuilderX 导出的 WGT 可单独检查。

```sh
npm run check:feed-bundle -- unpackage/release/__UNI__E0A1A41.wgt
```

版本管理器上传 WGT 时读取包内的 `app-service.js` 和 `androidPrivacy.json`，发布时检查 CDN 下载的成品，包括此前保存的草稿。检查覆盖曝光批次参数、广场与诗歌栏目、隐私说明和政策版本。只有详情浏览的 `events` 调用无法通过。

## 统计范围

去重只在本次运行和当前账号内生效。切换账号、强制结束进程或持续断网可能丢失未上报记录。曝光衡量展示机会，无法确认读者已读完内容。
