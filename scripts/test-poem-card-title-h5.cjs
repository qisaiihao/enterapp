// 启动 dev:h5 后，通过 H5_URL 指定本地站点。沿用诗歌页的离线数据和请求拦截。
const assert = require('node:assert/strict');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { withPoemFeed } = require('./test-poem-feed-modes-h5.cjs');

withPoemFeed(async (page, output) => {
  const toggle = '.poem-title-settings uni-switch';
  const preview = '.poem-title-preview .poem-card-title';
  const title = '.poem-square .poem-card-title';
  const openSettings = async () => {
    await page.evaluate(() => uni.navigateTo({ url: '/pages/settings/settings' }));
    await page.waitForSelector(toggle, { visible: true });
  };
  const closeSettings = async (target = '.poem-square .poem-card') => {
    await page.click('.settings-back-btn');
    await page.waitForSelector('.settings-page', { hidden: true });
    await page.waitForSelector(target, { visible: true });
  };
  const titleStyle = selector => page.$eval(selector, node => {
    const { fontSize, textAlign } = getComputedStyle(node);
    return { size: parseFloat(fontSize), align: textAlign };
  });
  const tapCard = async (card, expanded) => {
    await page.click(card);
    await page.waitForSelector(card + (expanded ? ' .post-content.expanded' : ' .post-content.collapsed'));
  };
  const tapPoem = (index, expanded) =>
    tapCard(`.poem-square .poem-card[data-index="${index}"] .post-content-navigator`, expanded);
  assert.equal(await page.$(title), null, '原创卡片默认不显示标题');
  await tapPoem(0, true);
  assert.equal(await page.$(title), null, '默认关闭时展开原创仍不显示标题');
  await tapPoem(0, false);
  await openSettings();
  assert.equal(await page.$(preview), null, '默认预览不显示标题');
  await page.click(toggle);
  await page.waitForSelector(preview, { visible: true });
  const settingsText = await page.$eval('.settings-page', node => node.textContent);
  assert.doesNotMatch(settingsText, /调整诗歌正文、详情正文等阅读文字的大小|仅用于「原创」和「读诗」/);
  assert.match(settingsText, /展开效果预览/);
  const standard = await titleStyle(preview);
  assert.equal(standard.align, 'center');
  await page.click('.title-align-options .font-size-option:first-child');
  assert.equal((await titleStyle(preview)).align, 'left');
  await page.click('.title-align-options .font-size-option:nth-child(3)');
  await page.click('.title-size-options .font-size-option:nth-child(3)');
  const chosen = await titleStyle(preview);
  assert.equal(chosen.align, 'right', '预览标题居右');
  assert.ok(chosen.size > standard.size, '特大字号应大于标准字号');
  await delay(250); // 等待选项背景色过渡结束
  await page.screenshot({ path: path.join(output, 'title-settings.png') });
  await closeSettings();
  assert.equal(await page.$(title), null, '开启后收起的原创卡片仍隐藏标题');
  await tapPoem(0, true);
  assert.equal(await page.$eval(title, node => node.textContent.trim()), '窗前');
  assert.deepEqual(await titleStyle(title), chosen, '已打开的原创列表使用预览设置');
  await tapPoem(0, false);
  assert.equal(await page.$(title), null, '再次收起原创卡片隐藏标题');
  await page.click('.custom-top-bar .poem-mode-tabs .poem-mode-tab:nth-child(2)');
  await page.waitForFunction(() => getCurrentPages().at(-1).$vm.postList?.[0]?._id === 'reading-0');
  assert.equal(await page.$(title), null, '收起的读诗卡片隐藏标题');
  await tapPoem(0, true);
  assert.equal(await page.$eval(title, node => node.textContent.trim()), '晚风');
  assert.deepEqual(await titleStyle(title), chosen, '读诗卡片沿用同一设置');
  await tapPoem(0, false);
  assert.equal(await page.$(title), null, '再次收起读诗卡片隐藏标题');
  await page.setViewport({ width: 1024, height: 768, isMobile: true, hasTouch: true });
  await page.waitForSelector('.poem-masonry .poem-card');
  assert.equal(await page.$(title), null, '双栏收起时均隐藏标题');
  for (const index of [2, 1, 0]) await tapPoem(index, true);
  assert.deepEqual(await page.$$eval('.poem-masonry .app-masonry-column', nodes =>
    nodes.map(node => node.querySelectorAll('.poem-card-title').length)), [2, 1], '双栏展开后都应用标题设置');
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.waitForSelector('.poem-masonry', { hidden: true });
  await openSettings();
  assert.deepEqual(await titleStyle(preview), chosen, '再次进入设置保留预览样式');
  await page.click(toggle);
  assert.equal(await page.$(preview), null, '关闭后预览隐藏标题');
  await closeSettings();
  assert.equal(await page.$(title), null, '关闭后已打开的读诗列表隐藏标题');
  await tapPoem(0, false);
  await tapPoem(0, true);
  assert.equal(await page.$(title), null, '关闭后重新展开读诗仍不显示标题');

  await page.click('.custom-top-bar .poem-mode-tab:first-child');
  await openSettings();
  await page.click(toggle);
  assert.deepEqual(await titleStyle(preview), chosen, '重新开启保留上次的字号和对齐方式');
  await closeSettings();
  await page.evaluate(() => {
    const vm = getCurrentPages().at(-1).$vm;
    vm.postList = [
      vm.normalizePoemCardPost({ _id: 'series', title: '四季', isSeries: true, content: '雪融了',
        seriesBlocks: [{ subtitle: '春', content: '雪融了' }, { subtitle: '夏', content: '蝉鸣' }] }),
      vm.normalizePoemCardPost({ _id: 'blank', title: '　 ', content: '无标题正文' })
    ];
  });
  const cover = '.stacked-series-card .post-content-navigator';
  await page.waitForSelector(cover);
  assert.equal(await page.$(title), null, '组诗封面隐藏标题');
  await page.click(cover);
  for (const subtitle of ['春', '夏']) {
    await page.waitForSelector('.series-single-card .poem-card-title');
    assert.equal(await page.$eval(title, node => node.textContent.trim()), '四季');
    assert.deepEqual(await titleStyle(title), chosen, '组诗每一页沿用标题样式');
    assert.equal(await page.$eval('.series-subtitle', node => node.textContent.trim()), subtitle);
    await page.click('.series-single-card');
  }
  await page.waitForSelector(cover);
  assert.equal(await page.$(title), null, '组诗翻到末尾收起后隐藏标题');
  await tapPoem(1, true);
  assert.equal(await page.$(title), null, '空白标题展开时也不占位');
  console.log('PASS H5 poem card title preview, alignment, size and both feed modes');

  // 两个作品集都通过 getPortfolioItems 加载，保留真实路由、数据处理和展开手势。
  const routeWarnings = [];
  page.on('console', message => {
    if (/Extraneous non-props attributes.*folder(Id|Name)/.test(message.text())) routeWarnings.push(message.text());
  });
  await page.evaluate(() => {
    const call = uni.$tcb.callFunction;
    uni.$tcb.callFunction = async request => {
      if (request.name !== 'getPortfolioItems') return call(request);
      const { userId, openid, skip } = request.data;
      const portfolioItems = skip ? [] : ['山中', '归途'].map((title, index) => ({
        _id: 'work-' + index, _openid: userId || openid, portfolioId: 'item-' + index,
        isPoem: true, isOriginal: true, title, content: '山间的风\n拂过归途'
      }));
      return { result: { success: true, portfolioItems } };
    };
  });
  let expected = chosen;
  for (const [route, owner, align, size] of [
    ['portfolio-detail', '本人', 1, 2],
    ['other-portfolio', '他人', 2, 1]
  ]) {
    const root = `.${route}-page`;
    const card = index => `${root} .post-content-navigator[data-index="${index}"]`;
    const heading = root + ' .poem-card-title';
    const url = `/pages-content/${route}/${route}?folderId=poems&folderName=${encodeURIComponent('诗集')}` +
      (route === 'other-portfolio' ? '&userId=another-poet' : '');
    await page.evaluate(url => uni.navigateTo({ url }), url);
    await page.waitForSelector(card(0) + ' .post-content.collapsed', { visible: true });
    assert.deepEqual(await page.evaluate(() => {
      const { folderId, folderName } = getCurrentPages().at(-1).$vm;
      return [folderId, folderName];
    }), ['poems', '诗集']);
    assert.deepEqual(routeWarnings, [], owner + '作品集路由参数不透传到多根节点');
    assert.equal(await page.$(heading), null, owner + '作品集收起时隐藏标题');
    await tapCard(card(0), true);
    assert.equal(await page.$eval(heading, node => node.textContent.trim()), '山中');
    assert.deepEqual(await titleStyle(heading), expected, owner + '作品集展开时沿用预览样式');

    await openSettings();
    await page.click(`.title-align-options .font-size-option:nth-child(${align})`);
    await page.click(`.title-size-options .font-size-option:nth-child(${size})`);
    const updated = await titleStyle(preview);
    assert.notEqual(updated.align, expected.align);
    assert.ok(updated.size < expected.size);
    await closeSettings(card(0) + ' .post-content.expanded');
    assert.deepEqual(await titleStyle(heading), updated, owner + '作品集返回时同步已展开的标题');
    expected = updated;
    await tapCard(card(0), false);
    assert.equal(await page.$(heading), null, owner + '作品集再次收起后隐藏标题');

    await page.setViewport({ width: 1024, height: 768, isMobile: true, hasTouch: true });
    await page.waitForSelector(root + ' .portfolio-poem-masonry', { visible: true });
    assert.equal(await page.$(heading), null, owner + '作品集双栏收起时隐藏标题');
    for (const index of [0, 1]) await tapCard(card(index), true);
    assert.deepEqual(await page.$$eval(root + ' .app-masonry-column', columns =>
      columns.map(column => column.querySelector('.poem-card-title')?.textContent.trim())),
    ['山中', '归途'], owner + '作品集两栏分别显示对应标题');
    await openSettings();
    const wide = await titleStyle(preview);
    await closeSettings(card(0));
    for (const index of [0, 1]) assert.deepEqual(await titleStyle(card(index) + ' .poem-card-title'), wide);
    await page.evaluate(() => uni.navigateBack());
    await page.waitForSelector(root, { hidden: true });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.waitForSelector('.poem-masonry', { hidden: true });
  }
  console.log('PASS H5 本人和他人作品集单栏、双栏展开标题与设置返回同步');
}).catch(error => { console.error(error); process.exitCode = 1; });
