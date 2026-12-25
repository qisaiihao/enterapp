const fs = require('node:fs');
const path = require('node:path');

const functions = path.join(__dirname, '../functions');
const source = fs.readFileSync(path.join(functions, '_shared/post-cleanup.js'));
const consumers = ['deletePost', 'adminManager', 'cancelAccount'];
const check = process.argv.includes('--check');
for (const name of consumers) {
  const target = path.join(functions, name, '_lib/post-cleanup.js');
  if (check) {
    if (!fs.existsSync(target) || !source.equals(fs.readFileSync(target))) {
      throw new Error('Post cleanup helper out of sync: ' + name);
    }
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, source);
  }
}
console.log('Post cleanup helper ' + (check ? 'verified' : 'synced') + ': ' + consumers.length + ' packages');
