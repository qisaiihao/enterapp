const fs = require('node:fs');
const path = require('node:path');
const helperPath = /^(api-cache|cache|mixins|utils|functions)\//;

// 只允许已确认无独立状态的模块按分包编译。素材缓存和诗社登录提示由主包的
// cache/core/manager 共享。follow-list 也要传递分包标识给它引用的 relation。
const localCopies = new Set([
  'api-cache/admin-manager', 'api-cache/board', 'api-cache/collage-materials',
  'api-cache/contact', 'api-cache/feedback', 'api-cache/post-report',
  'api-cache/relation', 'api-cache/societies',
  'mixins/favoriteRefresh', 'mixins/follow-list', 'mixins/pagination',
  'utils/activity', 'utils/feedback', 'utils/societySubmission'
]);

function mpSubpackageModules(inputDir) {
  const { parseJson } = require('@dcloudio/uni-cli-shared');
  const pagesFile = path.join(inputDir, 'pages.json');
  const relative = file => path.relative(inputDir, file).replace(/\\/g, '/');
  const tag = '?mpPackage=';
  let roots;

  function packageOf(id) {
    const [file, root] = id.split(tag);
    if (root) return root;
    const name = relative(file);
    return roots.find(root => name.startsWith(root + '/'));
  }

  // 沿所有引用链找到所属页面或组件。只要主包也引用，或多个分包共用，
  // 就保留 uni 原有位置。循环引用通过 visited 去重。
  function singlePackage(id, getModuleInfo) {
    const visited = new Set([id]);
    let owner;
    for (const current of visited) {
      const info = getModuleInfo(current);
      if (!info || info.isEntry) return;
      for (const importer of [...info.importers, ...info.dynamicImporters]) {
        const root = packageOf(importer);
        if (root) {
          if (owner && owner !== root) return;
          owner = root;
        } else if (helperPath.test(relative(importer))) {
          visited.add(importer);
        } else {
          return;
        }
      }
    }
    return owner;
  }

  return {
    name: 'mp-subpackage-modules',
    enforce: 'pre',
    buildStart() {
      this.addWatchFile(pagesFile);
      const pages = parseJson(fs.readFileSync(pagesFile, 'utf8'), true, pagesFile);
      roots = (pages.subPackages || pages.subpackages || []).map(pkg => pkg.root.replace(/\/$/, ''));
    },
    resolveId: {
      // 在 uni 的 @ 别名解析之前区分分包，防止跨包引用被合并为同一个模块。
      order: 'pre',
      handler(source, importer) {
        if (!importer || (!source.startsWith('@/') && !source.startsWith('.'))) return;
        const file = source.startsWith('@/') ? source.slice(2) : relative(path.resolve(path.dirname(importer), source));
        const name = file.replace(/\.js$/, '');
        if (!localCopies.has(name)) return;
        const root = packageOf(importer);
        if (root) return path.join(inputDir, name + '.js').replace(/\\/g, '/') + tag + root;
      }
    },
    outputOptions(options) {
      // 保留 uni 的页面、组件和 vendor 分块规则，由 Rollup 生成所有 require 路径。
      const original = options.manualChunks;
      if (typeof original !== 'function') return;
      options.manualChunks = (id, api) => {
        const name = original(id, api);
        if (!helperPath.test(name)) return name;
        const root = singlePackage(id, api.getModuleInfo);
        return root ? root + '/' + name : name;
      };
    }
  };
}

module.exports = { mpSubpackageModules };
