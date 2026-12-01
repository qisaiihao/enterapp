'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const ROOT_PROJECT_CONFIG = path.join(ROOT_DIR, 'project.config.json');
const MANIFEST_PATH = path.join(ROOT_DIR, 'manifest.json');
const DEFAULT_KEY_PATH =
  process.env.MP_UPLOAD_KEY_PATH ||
  'C:\\Users\\qisaihao\\Desktop\\enterkeydocs\\04_代码开发\\密钥\\小程序上传的key.key';

const BUILD_CANDIDATES = [
  path.join(ROOT_DIR, 'dist', 'build', 'mp-weixin'),
  path.join(ROOT_DIR, 'unpackage', 'dist', 'build', 'mp-weixin'),
];

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    if (key === 'dry-run' || key === 'help') {
      args[key] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`参数 --${key} 缺少值`);
    }
    args[key] = next;
    i += 1;
  }
  return args;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatTimestamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function resolveProjectPath(explicitPath) {
  if (explicitPath) {
    const resolved = path.isAbsolute(explicitPath)
      ? explicitPath
      : path.resolve(ROOT_DIR, explicitPath);
    if (!fs.existsSync(path.join(resolved, 'app.json'))) {
      throw new Error(`目标构建目录无效（缺少 app.json）：${resolved}`);
    }
    return resolved;
  }

  const valid = BUILD_CANDIDATES.filter((dir) => fs.existsSync(path.join(dir, 'app.json'))).map(
    (dir) => ({
      dir,
      mtimeMs: fs.statSync(path.join(dir, 'app.json')).mtimeMs,
    })
  );

  if (valid.length === 0) {
    throw new Error('未找到小程序构建产物，请先执行「构建小程序」。');
  }

  valid.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return valid[0].dir;
}

function readDefaultVersion() {
  if (!fs.existsSync(MANIFEST_PATH)) return '1.0.0';
  try {
    const manifest = readJson(MANIFEST_PATH);
    return String(manifest.versionName || '1.0.0').trim();
  } catch {
    return '1.0.0';
  }
}

function buildUploadSettings(projectConfig) {
  const s = (projectConfig && projectConfig.setting) || {};
  const minified = Boolean(s.minified);
  return {
    es6: s.es6 !== undefined ? Boolean(s.es6) : true,
    es7: s.enhance !== undefined ? Boolean(s.enhance) : true,
    minifyJS: minified,
    minifyWXML: s.minifyWXML !== undefined ? Boolean(s.minifyWXML) : minified,
    minifyWXSS: minified,
    minify: minified,
    autoPrefixWXSS: s.postcss !== undefined ? Boolean(s.postcss) : true,
    codeProtect: Boolean(s.uglifyFileName),
  };
}

function buildIgnores(projectConfig) {
  const ignores = ['node_modules/**/*'];
  const rules = (projectConfig && projectConfig.packOptions && projectConfig.packOptions.ignore) || [];
  for (const rule of rules) {
    const value = String(rule.value || '')
      .replace(/^\//, '')
      .replace(/\/$/, '');
    if (!value) continue;
    if (rule.type === 'folder') {
      ignores.push(`${value}/**/*`);
    } else if (rule.type === 'file') {
      ignores.push(value);
    }
  }
  return Array.from(new Set(ignores));
}

function formatPackageName(name) {
  if (name === '__APP__') return '主包';
  if (name === '__FULL__') return '整包合计';
  return `分包 ${name}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      '用法: node scripts/deploy/upload-mp-weixin.cjs [--project-path <dir>] [--key <keyfile>] [--version <ver>] [--desc <desc>] [--robot <1-30>] [--dry-run]'
    );
    return;
  }

  const projectPath = resolveProjectPath(args['project-path']);
  const keyPath = path.resolve(args.key || DEFAULT_KEY_PATH);
  if (!fs.existsSync(keyPath)) {
    throw new Error(`找不到小程序上传密钥文件：${keyPath}`);
  }

  const configPath = fs.existsSync(path.join(projectPath, 'project.config.json'))
    ? path.join(projectPath, 'project.config.json')
    : ROOT_PROJECT_CONFIG;
  if (!fs.existsSync(configPath)) {
    throw new Error(`找不到 project.config.json：${configPath}`);
  }
  const projectConfig = readJson(configPath);
  const appid = String(args.appid || projectConfig.appid || '').trim();
  if (!appid) {
    throw new Error('未能从 project.config.json 读取到有效的 appid');
  }

  const version = String(args.version || readDefaultVersion()).trim();
  if (!version) {
    throw new Error('版本号不能为空');
  }

  const desc = String(
    args.desc || `通过部署工具上传 (${formatTimestamp(new Date())})`
  ).trim();
  const robot = Number(args.robot || 1);
  if (!Number.isInteger(robot) || robot < 1 || robot > 30) {
    throw new Error(`robot 必须是 1-30 之间的整数，当前值：${args.robot}`);
  }

  const setting = buildUploadSettings(projectConfig);
  const ignores = buildIgnores(projectConfig);
  const relProjectPath = path.relative(ROOT_DIR, projectPath).replace(/\\/g, '/');

  console.log('=== 微信小程序 CI 上传 ===');
  console.log(`AppID：${appid}`);
  console.log(`构建目录：${relProjectPath}`);
  console.log(`版本号：${version}`);
  console.log(`备注：${desc}`);
  console.log(`CI 机器人：#${robot}`);
  console.log(`密钥文件：${keyPath}`);

  const ci = require('miniprogram-ci');

  if (args['dry-run']) {
    console.log('[dry-run] 校验通过，未执行实际上传。');
    return;
  }

  const project = new ci.Project({
    appid,
    type: 'miniProgram',
    projectPath,
    privateKeyPath: keyPath,
    ignores,
  });

  let lastProgressKey = '';
  const result = await ci.upload({
    project,
    version,
    desc,
    setting,
    robot,
    onProgressUpdate(info) {
      if (!info) return;
      const msg = typeof info === 'string' ? info : info.message || info._msg || '';
      const status = typeof info === 'object' ? info.status || info._status || '' : '';
      if (!msg) return;
      const key = `${status}:${msg}`;
      if (key === lastProgressKey) return;
      lastProgressKey = key;
      console.log(status ? `[${status}] ${msg}` : msg);
    },
  });

  console.log('\n=== 上传成功 ===');
  if (result && Array.isArray(result.subPackageInfo) && result.subPackageInfo.length > 0) {
    console.log('代码包体积汇总：');
    for (const item of result.subPackageInfo) {
      console.log(`  - ${formatPackageName(item.name)}：${formatBytes(item.size)}`);
    }
  }
  console.log('请前往微信公众平台「版本管理 -> 开发版本」查看、设为体验版或提交审核。');
}

main().catch((err) => {
  const message = err && err.message ? err.message : String(err);
  console.error(`\n[上传失败] ${message}`);
  if (/invalid ip/i.test(message)) {
    console.error('提示：当前公网 IP 未在微信小程序后台 IP 白名单中，请在「开发设置 -> 小程序代码上传」更新白名单或关闭白名单限制。');
  } else if (/invalid sig|private key/i.test(message)) {
    console.error('提示：上传密钥校验失败，请确认密钥文件与当前 AppID 匹配且未被重新生成覆盖。');
  }
  process.exit(1);
});
