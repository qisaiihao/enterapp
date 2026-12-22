const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const file = require.resolve('../functions/updateUserProfile/index.js');
const localRequire = createRequire(file);
const records = [
  { _openid: 'old' },
  { _openid: 'new', newUserGuide: 'community' },
  { _openid: 'skip', newUserGuide: 'community' }
];
const users = {
  where(fields) {
    const matches = () => records.filter(r => Object.entries(fields).every(([k, v]) => r[k] === v));
    return {
      field() { return this; }, limit() { return this; },
      async get() { return { data: matches() }; },
      async update({ data }) {
        const rows = matches();
        for (const r of rows) Object.assign(r, data);
        return { stats: { updated: rows.length } };
      }
    };
  }
};
const cloud = { init() {}, getWXContext: () => ({}), database: () => ({ collection: () => users }) };
const api = {};
vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
  require: name => name === 'wx-server-sdk' ? cloud : localRequire(name),
  global: {}, exports: api, console
});
const advance = (openid, step) => api.main({ openid, action: 'advanceGuide', step });
async function main() {
  assert.equal((await advance('old', 'start')).from, undefined);
  assert.equal(records[0].newUserGuide, undefined);
  const devices = await Promise.all([advance('new', 'start'), advance('new', 'start')]);
  assert.equal(devices.filter(r => r.from === 'community').length, 1);
  assert.equal((await advance('new', 'later')).stage, 'write');
  assert.equal((await advance('new', 'practice')).from, 'write');
  assert.equal((await advance('new', 'practice')).from, undefined);
  assert.equal((await advance('new', 'later')).stage, 'done');
  assert.equal((await advance('skip', 'start')).stage, 'invite');
  assert.equal((await advance('skip', 'practice')).from, 'invite');
  assert.equal((await advance('skip', 'start')).stage, 'done');
  console.log('新手引导账号隔离、跨端领取、延后与跳过通过');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
