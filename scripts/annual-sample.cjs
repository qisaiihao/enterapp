'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildReport } = require('../functions/prepareAnnualReports/report');
const titles = ('青背 午时梦 不堪疲惫的双眼 hunting_season 衡山路 阴雨天 荒原 sema 春天的树，秋天的树 夜晴空 在某个初春的夜晚 石榴想象 ' +
    '在祁连山侧腹，封锁，热泪 午后晒 午睡后 在青海其二 在青海 春天说过的话 睡梦间迷航 野蛮季候 在禁猎地的夜晚 怨恨的蝴蝶 ' +
    '蛰 野百合 在湖中心的夜晚 干旱时 雨季 水面 我想过 蚁穴 如果不是美酒 涉声存在的船只 想象的脚步 存在与你有关的呼吸 一群人散步 ' +
    '高中男友 风筝 一枚橘子 窗帘 雾 雨夜 渡口 入秋 暮春 白鹭 四月 十月的树 一扇门').split(' ');
const verses = [
    '月光落在水面上\n没有惊动一条鱼\n夜色轻轻合拢',
    '群山走向黄昏\n我在水面上\n读到一座远去的桥',
    '长街的红灯亮起\n雨落在一辆空车上\n晚风穿过树梢',
    '沿河的草地倒向春天\n白鹭在水面上\n写下两行小字',
    '我终于回到北方\n旧日的云朵落满肩头\n站台空无一人',
    '石榴在黄昏里裂开\n十月的阳光\n沿着墙根行走',
    '一盏灯亮在河的尽头\n云朵还在穿过城市\n月光刚刚抵达',
    '潮水把旧船推上岸\n冬天从一片枯叶开始\n我的手心还留着盐',
    '星光落在屋顶\n远山以外是另一座山\n群鸟低飞',
    '把春天放进抽屉\n把风声交给树木\n我想去海边',
    '窗外是另一场雪\n等我抬头的时候\n白桦树已经走远',
    '故乡的清晨\n露珠从叶尖落下\n刚好是一首诗'
];
const colors = '933B5B D8CF00 AABAAE F2EEE3 D98D29 42421E E2FAF4 61768D ACCAB2 D18120 312939 1C60A7 F39E6F 93D3F2 B19B9C E0CA91 B03B43 F8F2E2 E6E5E1 151B1E E9A752 849279 DDE6ED ACCAB2 78614D ECD8E4 F6E3DB F3C89E 15566D A94B27 F7C5DE B03225 2C3639 536D82 992E3B ACCAB2'.split(' ');
function sample(count = 48) {
    const user = { _openid: 'sample', nickName: '走河', createTime: '2025-09-14', bio: '鱼乃水之花。', avatarUrl: '/static/sticker/rat_drunk.png' };
    const posts = Array.from({ length: count }, (_, i) => {
        const bg = colors[i % colors.length];
        const days = i < 12 ? i * 7 : i < 21 ? 86 + (i - 12) * 3 : 114 + Math.round((i - 21) * 8.9) % 244;
        return { _id: String(i), _openid: user._openid, isOriginal: true, isPoem: true,
            votes: ({ 19: 19, 24: 15, 15: 14 })[i] || 1 + (i * 7) % 13,
            createTime: new Date(Date.UTC(2026, 11, 24 - days)), title: titles[i % titles.length].replace('_', ' '),
            backgroundColor: '#' + bg, textColor: parseInt(bg.slice(0, 2), 16) < 160 && !/^9[3][D]/.test(bg) ? '#FCF4E4' : '#281F19',
            content: verses[i % verses.length] + '\n\n' + verses[(i + 3) % verses.length] + '\n\n' + verses[(i + 7) % verses.length] };
    });
    return buildReport(user, posts);
}
if (require.main === module) {
    const folder = path.resolve(__dirname, '../unpackage');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'annual-preview.json'), JSON.stringify(sample()));
}
module.exports = { sample };
