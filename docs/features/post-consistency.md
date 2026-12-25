# 帖子关联、计数与定期对账

2026-12-22 更新。此次处理用户删帖、管理员删帖、评论删除、用户注销时的互动计数，以及历史未关联记录。账号标识另见 [Poem ID 保存查重](account-password-login.md#poem-id-保存查重)。

## 统计规则

- 只用原始 `posts._id` 判断帖子是否存在。私密、已隐藏、诗社可见和合并前保留的单篇均是有效目标。
- `votes` 只统计同一 `postId` 下 `type=post` 的点赞明细。`type=comment` 引用具体评论，不计入帖赞。评论及回复均计入 `commentCount`。
- 收藏夹重算 `itemCount`。作品集同时重算 `itemCount` 和 `postCount`。修复赞数导致跨档时，只核对受影响作者的成长统计。分档为 1–3、4–7、8–15、16 以上。匿名帖归真实作者。
- 普通删帖只清理上述关联及评论赞。历史对账不会移除云文件、审核、举报、消息或周刊快照。

## 写入与重试

[共享清理模块](../../functions/_shared/post-cleanup.js)由 `node scripts/sync-post-cleanup.cjs` 同步到三个部署目录。管理员和作者删帖先在同一事务内校验、更新成长值、登记 `post_cleanup_jobs` 和删除原帖。按原帖 ID 分批清理，成功后移除任务。失败时原作者或管理员可以用同一个帖子 ID 重试。已删除且没有待办的原帖不会再次扣成长值。管理员可以补清旧的未关联记录。账号注销专用任务只由通过注销验证的流程继续处理。

评论删除先阻止新增回复与点赞，再清理关联，最后在事务内按当前明细更新总数并删除本批评论。根评论保留到最后，超时后可由原作者重试。中断时已标记的评论可能仍展示，暂时不能回复或点赞。图片清理失败沿用原先的日志处理。

新增收藏和作品集条目先核对原帖与文件夹归属。评论点赞校验帖子、评论及所属关系，点赞和计数同事务提交。有 `isLiked` 的请求按目标状态执行，旧客户端未传时保留切换逻辑。只在新增时尝试通知。

**注销版本差异**　线上原版本会匿名化保留内容，仓库版本按[账号注销约定](account-cancellation.md)彻底删除。此次生产变更保留线上内容处置和身份核验规则，仅将注销时的撤赞改为分页、逐条事务更新、失败保留待处理记录与账号供重试。仓库的彻底删除版本复用相同的删帖清理逻辑。后续若整包发布 `cancelAccount`，会切换内容处置规则，需单独核对发布范围。

## 列表与评论翻页

四个读接口可以先于客户端发布。客户端升级后才能使用新的评论翻页按钮和游标。游标用于定位，每次请求仍按当前用户和帖子可见性重新查询。刷新列表时丢弃旧游标。

| 接口 | 当前行为 | 兼容说明 |
|---|---|---|
| `getMyLikedPosts` | 只查当前用户的 `type=post` 明细，按点赞时间和明细 ID 倒序。重复赞取最新一条，跳过不可见或已屏蔽的帖子，再补足一页 | 下一页优先回传 `nextCursor`。旧版 `skip` 按可显示的帖子数计算，深翻页成本较高 |
| `getComments` | 详情每次传 `pageSize=30`，允许 1–50。按评论时间和 ID 升序，主评和回复共同占用条数。将 `detachedReplies` 按 `parentId` 挂回对应主评 | 没有主评的页也可能有回复，按 `hasMore` 判断结束。无分页参数的旧详情与周刊保留首批 100 条范围，列表预览仍只取 3 条主评 |
| `getFollowingPosts` | 每次读 100 条关注和屏蔽关系，按作者分组后统一排序。帖子按时间、ID 倒序，缺时间的旧帖排在最后 | 兼容旧版 `skip` 和默认总数。首页和诗歌页续读时传尾帖位置并指定 `includeTotal=false` |
| `getFollowingUsersWithUpdate` | 读完全部关注关系，分批查资料、屏蔽和最近发帖时间，合并排序后再取头像栏需要的数量 | 默认展示 50 人，关注超过 200 人也会参与排序 |

“我的点赞”自行处理游标、切号和请求作废，用户分包不再依赖页码分页 mixin。小程序构建检查直接加载编译后的点赞页，执行首屏和两次触底，验证去重与末页停止。内容和工具分包继续检查原分页模块导出。正式环境 `getMyLikedPosts` 超时上限为 12 秒，用于兼容旧客户端的大偏移量。

读索引使用 `node scripts/backend-read-indexes.cjs --preview 集合 索引名` 逐个核对。按名称创建时将 `--preview` 换成 `--apply`。以下均为普通索引，旧索引保留。

| 集合 | 索引名 | 键顺序 |
|---|---|---|
| comments | post_cursor | postId ↑、createTime ↑、_id ↑ |
| votes_log | viewer_cursor | _openid ↑、type ↑、createTime ↓、_id ↓ |
| follows | following_cursor | followerId ↑、_id ↑ |
| blocks | blocker_cursor | blockerId ↑、_id ↑ |

离线回归见 `npm run test:vote-profile`、`npm run test:post-detail`、`npm run test:posts` 和 `npm run test:post-consistency`。本地 H5 开发服务启动后运行 `npm run test:post-detail:h5`，覆盖真实按钮、跨页回复、首屏缓存和访问权限收回。

## 每日检查

正式环境 `auditPostRelations` 的定时器 `post-relations-audit` 每天北京时间 04:20 运行。只读原始集合，日志标签为 `[post-relations-audit]`，不打印用户 ID、帖子内容或评论。无调用身份的管理端可用对应 Timer 事件手动复测。普通调用返回 `FORBIDDEN`。

| 指标 | 处理 |
|---|---|
| `orphanPostVotes`、`orphanCommentVotes`、`orphanComments`、`orphanFavorites`、`orphanPortfolioItems` | 先看待办，等正在进行的删除完成后复核 |
| `voteFixes`、`commentFixes` | 帖子计数与明细不一致的篇数。两项可重叠，不以净差为零替代逐帖核查 |
| `missingCommentVotes`、`wrongParentVotes`、`unknownVoteTypes` | 先查旧格式或异常写入，修复脚本会拒绝归属不明的记录 |
| `pendingCleanupJobs` | 查看待办时间和类型，按原入口重试。不能跳过注销身份校验或直接删任务 |
| `AUDIT_FAILED` | 当次统计不可用，核实云函数依赖、集合和权限后重试 |

各聚合分别执行，写入期间可能存在短暂差异。定时器仅记录汇总，不自动删除或修正历史数据。

## 管理端修复

`post_cleanup_jobs` 和 `post_repair_archive` 应为 `ADMINONLY`。创建新的环境时，先按 `scripts/init-societies-db.cjs` 导出的 `initialize` 方法指定这两张集合并回读权限。命令使用项目配置和本机 CloudBase CLI 账号，避免把凭据写入仓库。

1. 运行 `npm run db:reconcile-posts` 只读检查，核实环境、数量、历史口径和影响。空库、记录归属不明、分页异常或扫描期间数量变化都会停止。只读结果中的 `digest` 绑定环境和待修改记录。
2. 运行 `npm run db:reconcile-posts -- --apply <digest>` 重新核对计划。每次返回新的 `archive run` 编号。每条记录在同一事务中留存可恢复内容、回读核对并移动或修改原记录。遇到原帖恢复、正在删除、记录变化或写入冲突会停止对应操作。已提交的事务保留，整批不保证同时完成。
3. 网络中断先核对归档批次和剩余差异。已移动的记录不会进入下次计划。若上一批涉及文件夹或成长统计，运行 `npm run db:reconcile-posts -- --derived <run>` 核算派生计数。重新预览剩余记录并使用新的摘要，完成后再跑只读检查和定时对账。
4. 需要撤销时先核实账号注销、数据保留和新互动情况。在受控窗口内按批次逆序使用 `npm run db:reconcile-posts -- --restore <run>`。只还原该批归档关系和改过的字段。已有同 ID 记录或计数再次变化会阻止覆盖。还原操作也按记录提交，处理中断后可继续，已还原记录会跳过。还原后需再次对账。不要用还原操作恢复已要求删除的用户内容。

归档含原评论和互动标识，仅用于受限恢复。未配置自动过期，后续应按项目保留规则处理过期备份和注销相关数据，避免公开导出。运行 `npm run test:post-consistency` 可离线验证授权、重试、跨帖隔离、归档与恢复、统计及计数一致性。

## 12 月 22 日修复结果

正式库归档了 684 条帖子赞、106 条评论、10 条收藏、10 条作品集条目，另有 31 条关联评论赞，共 841 条。根据明细校准了 7 篇帖子赞数和 23 篇评论数，涉及 26 篇不同的帖子。校准的赞数合计减少 191，评论数合计增加 89。核对了 10 个收藏夹、8 个作品集和 3 位作者的成长统计。

全量读取复查与线上聚合复查均为零差异。手动触发对账通过，定时器已回读确认启用。账号注销、实际删帖的端到端测试使用隔离数据或内存模拟，未对真实账号和现存作品执行破坏性测试。
