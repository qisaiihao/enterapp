'use strict';

// 从解压的函数包读取该版本的依赖。输出到独立目录，供增量发布。
// node scripts/bundle-feed-sdk.cjs <解压目录> <增量目录>
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');

function bundleFeedSdk(source, destination) {
  const modules = path.resolve(source, 'node_modules');
  const entry = path.join('node_modules', 'wx-server-sdk', 'index.js');
  const out = path.resolve(destination, entry);
  if (out === path.resolve(source, entry)) throw Error('输出目录须与原始函数包分开');
  const result = esbuild.buildSync({
    absWorkingDir: path.resolve(source),
    entryPoints: [entry], outfile: out, write: false, metafile: true,
    bundle: true, platform: 'node', format: 'cjs', target: 'node10.15',
    minify: true, keepNames: true, legalComments: 'inline',
    // follow-redirects 可选的调试依赖，保留原有按需加载方式。
    external: ['debug']
  });
  for (const file of Object.keys(result.metafile.inputs)) {
    if (!path.resolve(source, file).startsWith(modules + path.sep)) {
      throw Error('函数包缺少依赖，解析到了外部文件 ' + file);
    }
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, result.outputFiles[0].contents);
  return out;
}

if (require.main === module) {
  if (process.argv.length !== 4) throw Error('需要原始函数目录和增量目录');
  console.log(bundleFeedSdk(process.argv[2], process.argv[3]));
}
module.exports = { bundleFeedSdk };
