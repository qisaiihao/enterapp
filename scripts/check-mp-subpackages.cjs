const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// 复用 miniprogram-ci 代码质量检查的本地依赖分析，无需上传密钥。
const { Analyzer } = require('miniprogram-ci/dist/common/code-analyse');
const { CodeDenpendencyQualityChecker } = require('miniprogram-ci/dist/ci/utils/codeDenpendencyQualityChecker');

async function check() {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '../dist/build/mp-weixin')).replace(/\\/g, '/');
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const { setting } = read('project.config.json');
  const app = read('app.json');
  const roots = (app.subPackages || app.subpackages || []).map(pkg => pkg.root.replace(/\/$/, '') + '/');
  const packageOf = file => roots.find(prefix => file.startsWith(prefix));
  const analyzer = new Analyzer({ root, type: 'miniprogram', plugins: [] });
  try {
    await analyzer.analyse();
    const modules = analyzer.graph.modules.filter(item => item.type === 'Js');
    assert.ok(modules.some(item => item.path === 'app.js'), '未分析到小程序入口');
    for (const item of modules) {
      assert.ok(!item.buildError && !item.errors.length, `JS 解析失败 ${item.path}`);
      for (const dep of item.deps) {
        assert.ok(!dep.error, `${item.path} 无法加载 ${dep.request}`);
        if (dep.module?.type !== 'Js') continue;
        const target = packageOf(dep.module.path);
        assert.ok(!target || target === packageOf(item.path), `跨分包引用 ${item.path} → ${dep.module.path}`);
      }
    }
    const checker = new CodeDenpendencyQualityChecker({ setting }, analyzer);
    const { files } = checker.checkOnlyUsedByOtherPackagesJs();
    assert.deepEqual(files, [], '主包中存在只有分包使用的 JS');
    console.log(`[check-mp-subpackages] PASS 检查了 ${modules.length} 个 JS，主包未使用的分包 JS 为 0`);
  } finally {
    analyzer.destroy();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
