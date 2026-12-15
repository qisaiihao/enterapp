const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Vue 能解析同名递归组件，但微信端还需要在使用该标签的 WXML 对应的 JSON 中注册。
const output = process.argv[2] || path.join(__dirname, '../dist/build/mp-weixin');
const read = file => fs.readFileSync(path.join(output, 'components', file), 'utf8');
const list = read('CommentList.wxml');
const item = read('CommentItem.wxml');
const { usingComponents } = JSON.parse(read('CommentList.json'));

assert.ok(usingComponents?.['comment-item'], '评论列表未注册 comment-item');
assert.doesNotMatch(item, /<comment-item\b/, 'CommentItem 递归引用自身会导致微信端回复不可见');
assert.match(item, /<slot\b/, '一级评论缺少显示回复的插槽');
assert.match(list, /replies-container[^>]*>\s*<comment-item\b[^>]*\bwx:for=/, '回复列表缺少评论组件循环');
console.log('[check-mp-comment-replies] PASS');
