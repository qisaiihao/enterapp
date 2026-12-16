'use strict';

// Runs once in Node with ICU. No third-party text processing or poem uploads.
const segmenter = new Intl.Segmenter('zh-Hans', { granularity: 'word' });
const stop = new Set((
  '的 了 吗 呢 啊 着 过 在 只是 这里 那里 我 你 他 她 它 我们 你们 他们 她们 自己 还是 我的 你的 他的 她的 它的 ' +
  '没有 不是 可以 一个 一些 一点 一切 一直 这个 那个 这些 那些 这样 那样 怎么 什么 如何 为什么 所以 因为 如果 但是 ' +
  '于是 仿佛 好像 只有 还有 就是 时候 不能 已经 觉得 开始 知道 到了 现在 看见 很多 不过 以及 或者 永远 ' +
  '不 也 只 才 又 要 就 的时 无法 然后 总是 不再 真的 可能 一样 不会 不要 不是 是否 那么 别人 ' +
  '落在 写下 回到 走向 穿过 交给 听见 变成 把它 刚刚 我的手 刚好 终于 想去 好的 等到 一座 一辆 一片 一盏 一场 别的 ' +
  'the a an i me my of and to be you your are is in on for as at from with'
).split(' '));
const singles = new Set(Array.from('水月海风云雪星鸟火光雨山河夜花梦树叶石雾诗酒路天人春夏秋冬灯日岛鱼江城沙岸船桥草猫狗爱心家鸟钟'));
const defaultInk = ['#4bb488', '#67c39b', '#86d1ad', '#9fdcb9', '#bce8cc', '#d1efdc'];

// Vary HSL lightness without changing the card's hue. Both renderers use white paper.
function cloudInks(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return defaultInk;
  const rgb = color.slice(1).match(/../g).map(c => parseInt(c, 16));
  const lightness = (Math.max(...rgb) + Math.min(...rgb)) / 2;
  const tint = rgb.map(c => (c - lightness) / Math.max(1, Math.min(lightness, 255 - lightness)));
  const at = level => tint.map(c => Math.round(level + c * Math.min(level, 255 - level)));
  // Find the lightest printable tone for each end of the scale, once per report.
  function lightest(contrast) {
    let low = 0, high = 255;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const [r, g, b] = at(mid).map(c => c / 255)
        .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
      const luminance = .2126 * r + .7152 * g + .0722 * b;
      if (1.05 / (.05 + luminance) >= contrast) low = mid;
      else high = mid - 1;
    }
    return low;
  }
  const main = Math.min(lightness, lightest(5));
  const pale = lightest(3);
  return [0, .2, .4, .6, .8, 1].map(t => '#' + at(main + (pale - main) * t)
    .map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase());
}

function rankedWords(poems) {
  const counts = new Map();
  for (const poem of poems) {
    for (const { segment, isWordLike } of segmenter.segment(poem.body)) {
      const word = segment.toLowerCase().replace(/^([\p{Script=Han}]{2,})[上下里]$/u, '$1');
      if (!isWordLike || stop.has(word) || (word.length < 2 && !singles.has(word))
        || word.length > 8 || !/^[\p{L}]+$/u.test(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 90);
}

// Unit square of 1000 × 1000. Positions, rotation and ink are shared by the screen and poster.
function wordCloud(poems, color) {
  const ranked = rankedWords(poems);
  const ink = cloudInks(color);
  const placed = [];
  const boxes = [];
  ranked.forEach(([word, count], rank) => {
    const vertical = rank > 1 && (rank % 5 === 3 || rank % 7 === 5);
    const size = Math.round(Math.min(420 / word.length,
      20 + (rank ? 72 : 104) * Math.sqrt(count / ranked[0][1]) / Math.pow(rank + 1, 0.22)));
    const long = Math.ceil(size * word.length / 2) + 5;
    const short = Math.ceil(size / 2) + 5;
    const w = vertical ? short : long;
    const h = vertical ? long : short;
    for (let n = 0; n < 2100; n++) {
      const angle = 2.39996323 * n + rank * 0.82;
      const x = Math.round(500 + 10.8 * Math.sqrt(n) * Math.cos(angle));
      const y = Math.round(500 + 10.8 * Math.sqrt(n) * Math.sin(angle));
      if (Math.hypot(Math.abs(x - 500) + w, Math.abs(y - 500) + h) > 500) continue;
      if (boxes.some(b => Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < b.h + h)) continue;
      boxes.push({ x, y, w, h });
      placed.push({ word, size, x, y, vertical, ink: ink[rank < 3 ? rank : (rank * 7 + count) % ink.length] });
      break;
    }
  });
  return placed;
}

module.exports = { wordCloud };
