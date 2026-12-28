const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');

async function main() {
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), '仅测试本地 H5');
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const width = Number(process.env.TAG_WIDTH || 390);
    const height = Number(process.env.TAG_HEIGHT || 844);
    await page.setViewport({ width, height, isMobile: width < 600, hasTouch: true });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      const local = url.origin === base.origin || ['data:', 'about:'].includes(url.protocol);
      if (local && ['GET', 'HEAD'].includes(request.method())) request.continue();
      else request.abort();
    });
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'networkidle2', timeout: 45000 });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async isDark => {
      const source = await (await fetch('/components/TagSelectorModal.vue')).text();
      const { h, ref, render } = await import(source.match(/from "([^"\n]*vue\.runtime\.esm\.js[^"\n]*)"/)[1]);
      const modal = (await import('/components/TagSelectorModal.vue')).default;
      const { tagCategories } = await import('/utils/tagCategories.js');
      (await import('/utils/theme.js')).setThemeMode(isDark ? 'dark' : 'light');
      const tags = ref([]);
      const node = h(() => h(modal, {
        show: true, tagCategories, isDark, selectedTags: tags.value, onUpdate: value => { tags.value = value; }
      }));
      node.appContext = getCurrentPages().at(-1).$vm.$.appContext;
      document.getElementById('app').style.display = 'none';
      render(node, document.body.appendChild(document.createElement('div')));
      window.readTags = () => [...tags.value];
    }, process.env.TAG_DARK === '1');
    await page.$eval('.tag-selector-mask', mask => Promise.all(mask.getAnimations({ subtree: true }).map(a => a.finished)));
    const labels = selector => page.$$eval(selector, els => els.map(el => el.textContent.trim()));
    const tags = () => page.evaluate(() => window.readTags());
    const add = () => width < 600 ? page.tap('.custom-tag-input uni-button') : page.click('.custom-tag-input uni-button');
    const fields = '.custom-tag-input .template-fields';
    const type = text => page.keyboard.sendCharacter(text);
    const snap = async name => {
      if (process.env.TAG_SHOTS) await page.screenshot({ path: `unpackage/fillable-tags-${width}-${name}.png`, fullPage: true });
    };

    assert.deepEqual((await labels('.category-item')).slice(0, 2), ['可填标签', '内容主题']);
    await page.click('.category-item:first-child');
    const templates = await labels('.preset-tag');
    assert.equal(templates.length, 30);
    assert.equal(new Set(templates).size, templates.length);
    await snap('before');
    const clickTemplate = async value => {
      const index = templates.indexOf(value);
      assert.ok(index >= 0, value);
      await page.click(`.preset-tag:nth-child(${index + 1})`);
    };
    const choose = async value => {
      await clickTemplate(value);
      await page.waitForSelector(fields + ' input:focus');
      const layout = await page.$eval(fields, el =>
        [...el.querySelectorAll('.fixed-text, input')].map(part =>
          part.matches('input') ? '__' : part.textContent.trim()).join(''));
      assert.equal(layout, value, '固定文字与空输入框按模板顺序排列');
      const values = await page.$$eval(fields + ' input', els => els.map(el => el.value));
      assert.deepEqual(values, Array(value.split('__').length - 1).fill(''), '每个空对应一个独立的空输入框');
      assert.ok(await page.$eval('.custom-tag-input', el =>
        [...el.querySelectorAll('input, .fixed-text, uni-button')].every(part => {
          const r = part.getBoundingClientRect();
          return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        })), '固定文字、输入框和添加按钮都在视口内');
      assert.ok(await page.$eval(fields, el => el.querySelector('input') === document.activeElement));
      assert.deepEqual(await labels('.custom-tag-input uni-button'), ['添加']);
    };
    const clickField = async index => (await page.$$(fields + ' input'))[index].click();
    const checkCustomInput = async () => {
      assert.equal(await page.$(fields), null);
      assert.equal(await page.$eval('.custom-tag-input input', el => el.value), '');
    };

    for (const template of templates) await choose(template);
    await choose('在__和__之间');
    await snap('empty');
    await choose('现在是__季');
    await type('秋');
    await clickTemplate('现在是__季');
    await checkCustomInput();
    await choose('好__');
    await type('久');
    await choose('现在是__季');
    await type('春');
    assert.deepEqual(await tags(), [], '选择和输入均不会直接添加');
    await add();
    assert.deepEqual(await tags(), ['现在是春季']);
    await checkCustomInput();

    await choose('从__到__');
    await clickField(1);
    await type('黄昏');
    await add();
    assert.deepEqual(await tags(), ['现在是春季'], '未填完的模板不能添加');
    await page.evaluate(() => uni.hideToast());
    await clickField(0);
    await type('清晨');
    assert.ok(await page.$eval(fields, el => el.querySelector('input') === document.activeElement), '输入不跳焦');
    await snap('double');
    await add();
    assert.deepEqual(await tags(), ['现在是春季', '从清晨到黄昏']);

    await choose('__');
    await page.keyboard.type('远行');
    await add();
    const selected = ['现在是春季', '从清晨到黄昏', '远行'];
    assert.deepEqual(await tags(), selected);
    await choose('__梦');
    await type('旧');
    await page.click('.category-item:nth-child(2)');
    await checkCustomInput();
    await page.click('.preset-tag:first-child');
    assert.deepEqual(await tags(), [...selected, '爱情']);
    await page.click('.preset-tag:first-child');
    assert.deepEqual(await tags(), selected);

    await page.click('.category-item:first-child');
    await choose('从__到__');
    await page.keyboard.type('春暖花开');
    await clickField(1);
    await page.keyboard.type('大雪纷飞');
    await add();
    assert.deepEqual(await tags(), [...selected, '从春暖花开到大雪纷飞']);
    await choose('从__到__');
    await type('日出东方');
    await clickField(1);
    await type('月上柳梢头');
    await add();
    assert.deepEqual(await tags(), [...selected, '从春暖花开到大雪纷飞'], '超过 10 字不能提交');
    await page.evaluate(() => uni.hideToast());
    await choose('__');
    await type('远行');
    await add();
    assert.equal((await tags()).length, 4, '不重复添加');
    await page.evaluate(() => uni.hideToast());
    await clickTemplate('__');
    await page.click('.custom-tag-input input');
    await page.keyboard.type('夜读');
    await add();
    assert.deepEqual(await tags(), [...selected, '从春暖花开到大雪纷飞', '夜读']);
    await page.waitForFunction(() => document.querySelector('.custom-tag-input input').value === '');
    await choose('好__');
    await type('天气');
    await add();
    assert.equal((await tags()).length, 5, '最多添加五个标签');
    console.log('[test-fillable-tags-h5] PASS');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
