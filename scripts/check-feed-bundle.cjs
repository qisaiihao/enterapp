'use strict';

const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { version } = require('../androidPrivacy.json');

// 详情浏览也会调用 recordEventBatch，需要确认同一次调用传入了曝光批次。
function checkFeedBundle(read) {
  const js = read('app-service.js');
  const batch = /["']recordEventBatch["']\s*,\s*\{([^{}]*)\}/g;
  const sendsImpressions = Array.from(js.matchAll(batch)).some(([, payload]) =>
    /\bbatchId\b/.test(payload) && /\bimpressions\b/.test(payload));
  if (!sendsImpressions) throw Error('缺少列表曝光上报 recordEventBatch({ batchId, impressions })');
  if (!js.includes('impression-source') || !js.includes('home_random') || !js.includes('original_following_author')) {
    throw Error('缺少广场或诗歌列表的曝光栏目');
  }
  if (!js.includes('内容展示统计') || !js.includes(version) || JSON.parse(read('androidPrivacy.json')).version !== version) {
    throw Error('缺少内容展示统计说明或隐私政策版本不符，预期 ' + version);
  }
}

function checkWgt(file) {
  const archive = new AdmZip(file);
  checkFeedBundle(name => archive.readAsText(name));
}

module.exports = { checkWgt };

if (require.main === module) {
  const input = process.argv[2] || process.env.UNI_OUTPUT_DIR || path.join(__dirname, '../dist/build/app');
  try {
    if (fs.statSync(input).isDirectory()) checkFeedBundle(name => fs.readFileSync(path.join(input, name), 'utf8'));
    else checkWgt(input);
    console.log('[check-feed-bundle] PASS ' + input);
  } catch (error) {
    console.error('[check-feed-bundle] ' + error.message);
    process.exitCode = 1;
  }
}
