# 诗歌卡片签名

从「修改资料」进入「签名调整」。在「签个名吧~」下方的操作行，可以切换自动去白底、点上传图标选图、调整签名或删除签名。点整块棋盘格或已有的签名也可以选图。取消选图会保留原签名。

调整页同时展示收起和展开的两张示例卡片。直接拖动签名可以移动，拉动选框右下角或双指捏合、张开可以等比缩放。「隐藏签名」只影响这一种卡片，再次显示时会沿用原有大小和位置。「恢复默认」将这一种卡片的签名恢复为可见、初始大小和默认位置。

已有签名点「保存位置」即可同时保存两套设置，其他未提交的资料不受影响。刚选好的新图点「完成」后，回到修改资料页点「enter」一起审核并提交签名图片和位置。直接返回会放弃本次位置调整。

发布页只预览，点击卡片可以展开或收起。新旧作品共用作者的设置。组诗封面使用收起设置，展开后的各页共用展开设置。匿名和非原创诗歌不展示发布者签名。

## 存储与导出

`users.signatureLayout` 包含 `excerpt` 和 `full`。每项的 `visible` 控制显示，`size` 为默认大小的百分比（25 到 150），`position` 为默认位置 `null` 或坐标 `{ x, bottom }`。横向按可移动宽度计算，0 和 1 分别贴近左、右边缘。纵向记录签名框下沿到诗歌正文卡片底边的距离，单位为 rpx。诗歌变长时这个距离不变，卡片过短时将签名限制在卡片内。

云函数在读取时按作者合并设置，不批量改写旧帖。没有个人设置的旧作和草稿仍支持单篇的 `{ x, y }` 比例坐标。无原帖可关联的周刊条目沿用存档。详情页和周刊导出使用 `full`，绘制时给水印留出空间。没有个人设置且没有单篇布局时，导出会沿用当前账号此前在本机为这首诗选择的大小和显示状态。

## 发布

先用 `node scripts/sync-posts-shared.cjs --check` 验证共享模块，再配套更新下列云函数和客户端。

- 资料保存和读取使用 `updateUserProfile`、`getMyProfileData`、`getUserProfile`。
- 列表和详情使用 `getPostList`、`getFollowingPosts`、`getPoemContentFeed`、`getPostDetail`。
- 作品集、诗社和周刊使用 `getPortfolioItems`、`getOtherPortfolioItems`、`societyManager`、`getWeeklyContent`。

## 回归检查

`npm run test:signature` 覆盖资料保存、失败重试、历史作品、作者隔离和隐私。运行 H5 开发服务后，设置 `H5_URL` 指向本机地址，再执行以下测试。

- `node scripts/test-signature-preview-h5.cjs` 检查图标、签名区域选图与新图暂存。
- `node scripts/test-share-card-signature-h5.cjs` 检查拖动、缩放、保存、发布预览、长短卡片和导出。
- `node scripts/test-secondary-signature-h5.cjs` 检查作品集、周榜、活动和诗社卡片。
