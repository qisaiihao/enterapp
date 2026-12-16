const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./posts-memory-db.cjs');

function weeklyAdmin(count = 165, options = {}) {
  cloud.init({ env: 'weekly-admin-offline' });
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const posts = Array.from({ length: count }, (_, i) => ({
    _id: 'p' + i, schemaVersion: 2, publishMode: 'poem', isOriginal: true,
    _openid: 'poet-' + (i % 3), authorName: ['白榆', '南乔', '闻川'][i % 3],
    title: ['晒被子', '冬至以前', '渡口'][i] || '无题 ' + i,
    content: i === 0 ? '母亲把冬天抱到楼顶\n一床挨着一床\n\n傍晚，我去帮她收\n两个人抬着\n一整天的太阳' :
      i === 1 ? '奶奶把黄昏往回拨了拨\n从五点半，拨到五点\n\n开饭时\n小窗里果然多出\n半碗亮光' :
        i === 2 ? '渡船解开了缆绳\n岸边那棵柳树\n还在水里挽留\n'.repeat(15) : '第一行\n第二行\n\n第三行',
    highlightLines: i === 0 ? ['一整天的太阳'] : [],
    joinedActivityId: i % 2 ? 'snow' : 'winter', joinedActivityTitleSnapshot: i % 2 ? '初雪' : '冬日来信',
    createTime: new Date(+now - i * 1000)
  }));
  const { db, tables, calls } = memoryDb({ posts, activities: [
    { _id: 'winter', title: '冬日来信', startTime: now, sortWeight: 1 },
    { _id: 'snow', title: '初雪', startTime: now, sortWeight: 0 }
  ] }, cloud.database().command, options);
  const file = path.resolve(__dirname, '../../functions/adminManager/index.js');
  const context = {
    exports: {}, Date, console: { log() {}, warn() {}, error: options.onError || console.error },
    require(name) {
      if (name === 'wx-server-sdk') return { init() {}, database: () => db, getWXContext: () => ({ OPENID: options.user?.() || 'editor' }) };
      if (name === './_lib/admin-auth') return { isAdminByPoemId: options.isAdmin || (async () => true) };
      return require(path.resolve(path.dirname(file), name));
    }
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
  return { tables, calls, run: data => context.exports.main(data) };
}
module.exports = weeklyAdmin;
