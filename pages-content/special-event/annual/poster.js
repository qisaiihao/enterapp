import fontManager from '@/utils/fontManager.js';
import { exportShareCanvas } from '@/utils/shareCanvas.js';
import { timeline, inkName, dateText, timelineFont } from './layout.js';

export const CANVAS_ID = 'annualPoster';
export const WIDTH = 1242;
export const HEIGHT = 1660;
const BLACK = '#161414';
const OLIVE = '#809076';

function painter(ctx) {
    const family = fontManager.getRuntimeFontFamily('汇文明朝');
    const fill = color => ctx.setFillStyle(color);
    function rect(x, y, w, h, color, radius = 0) {
        fill(color);
        if (!radius) return ctx.fillRect(x, y, w, h);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + w - radius, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius);
        ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.fill();
    }
    function label(value, x, y, size, width, color = BLACK, align = 'left', face = '"' + family + '"', weight = 400) {
        if (!value) return;
        const chars = Array.from(String(value).replace(/\s+/g, ' '));
        let used = 0;
        let end = 0;
        for (const c of chars) {
            used += size * (/[\u0000-\u007f]/.test(c) ? .62 : 1.02);
            if (used > width) break;
            end++;
        }
        const line = end < chars.length ? chars.slice(0, Math.max(1, end - 1)).join('') + '…' : chars.join('');
        fill(color);
        ctx.setFontSize(size);
        ctx.font = weight + ' ' + size + 'px ' + face;
        ctx.setTextAlign(align);
        ctx.setTextBaseline('middle');
        ctx.fillText(line, x, y);
    }
    function picture(info, x, y, w, h, cover = false) {
        if (!info?.path) return;
        const ratio = info.width / info.height;
        if (cover) {
            const side = Math.min(info.width, info.height);
            ctx.drawImage(info.path, (info.width - side) / 2, (info.height - side) / 2, side, side, x, y, w, h);
        } else {
            const dw = Math.min(w, h * ratio);
            const dh = Math.min(h, w / ratio);
            ctx.drawImage(info.path, x + w - dw, y + (h - dh) / 2, dw, dh);
        }
    }
    return { rect, label, picture };
}

function drawWork(p, report, signature) {
    const { cards, nickname } = report;
    const cols = cards.length < 6 ? 1 : cards.length < 21 ? 2 : Math.min(6, Math.max(3, Math.ceil(Math.sqrt(cards.length / 5.45))));
    const pitch = 310 / cols;
    const size = pitch * .956;
    // Keep the full archive scrollable in the story. For extremely prolific
    // authors spread representative cards across the whole year on paper.
    const count = Math.min(cards.length, Math.floor(1646 / pitch) * cols);
    const selection = Array.from({ length: count }, (_, i) => cards[Math.round(i * (cards.length - 1) / Math.max(1, count - 1))]);
    selection.forEach((card, i) => {
        const x = 10 + i % cols * pitch;
        const y = 13 + Math.floor(i / cols) * pitch;
        const ink = card.fg || BLACK;
        p.rect(x, y, size, size, card.bg || '#f5f3ec', size * .052);
        p.label(card.title, x + size * .075, y + size * .14, size * .08, size * .86, ink);
        card.lines.forEach((line, n) => p.label(line, x + size * .075, y + size * (.31 + n * .115), size * .062, size * .85, ink));
        if (signature) p.picture(signature, x + size * .67, y + size * .79, size * .26, size * .14);
        else p.label(nickname, x + size * .92, y + size * .86, size * .068, size * .84, ink, 'right');
    });
    const list = cards.length <= 114 ? cards : selection.slice(0, 114);
    const columns = list.length < 21 ? 1 : 2;
    let font = columns === 1 ? 25 : 18;
    let track;
    do {
        track = timeline(list, 522, HEIGHT - 28, columns, font);
        if (track.height <= HEIGHT - 28) break;
        font -= .5;
    } while (font > 6);
    track.headings.forEach(h => {
        const x = h.x + 352;
        const y = h.y + 14;
        p.rect(x, y + font * .55, 2.1, h.bottom - h.y, OLIVE);
        p.rect(x, y + font * .55, 13, 2.1, OLIVE);
        p.label(h.label, x + 24, y + font * .56, font, 225, OLIVE, 'left', timelineFont, 600);
    });
    track.positions.forEach((pos, i) => {
        const x = pos.x + 379;
        const w = 522 / columns - 47;
        p.label(pos.day, x, 14 + pos.y + font * .38, font * .85, w, '#999', 'left', timelineFont);
        p.label(list[i].title, x, 14 + pos.y + font * 1.62, font, w, '#333', 'left', timelineFont);
    });
}

function drawSummary(p, ctx, report, media) {
    const right = (str, y, size = 34, width = 344) => p.label(str, 1208, y, size, width, BLACK, 'right');
    const { total, year, month, days, color, cloud } = report;
    right(year + '年，', 149, 44);
    right('你一共写了' + total + '首诗', 241, total > 99 ? 32 : 35);
    right('坚持创作了' + days + '天', 332);
    right(month + '月，', 480, 38);
    right('是你创作最多的一个月', 552, 30);
    if (cloud.length) {
        right('你的常用词汇是', 678);
        right(cloud[0].word, 749, 39);
    }
    if (color) {
        right('你的爱用色卡是', 843);
        p.rect(1120, 896, 88, 40, '#deded8', 6);
        p.rect(1122, 898, 84, 36, color, 5);
        p.label(inkName(color), 1101, 917, 23, 236, BLACK, 'right');
    }
    right('很幸运', 1056, 26);
    right('我们能一起走过这一年，', 1094, 26);
    right('我们的朋友', 1134, 26);
    if (media.signature) p.picture(media.signature, 986, 1178, 220, 76);
    else right(report.nickname, 1211, 39);
    cloud.forEach(item => {
        ctx.save();
        ctx.translate(848 + item.x * .37, 1280 + item.y * .37);
        if (item.vertical) ctx.rotate(Math.PI / 2);
        p.label(item.word, 0, 0, item.size * .37, 360, item.ink, 'center', 'sans-serif');
        ctx.restore();
    });
    if (media.avatar) p.picture(media.avatar, 1081, 1502, 113, 113, true);
    const bio = (report.bio || '').split('\n').filter(Boolean).slice(0, 3);
    bio.forEach((line, i) => {
        const size = Math.min(40, Math.max(23, 322 / Array.from(line).length));
        p.label(line, 1064, 1594 - (bio.length - i - 1) * 44, size, 343, BLACK, 'right');
    });
}

function drawGreeting(p, report, media) {
    p.label(report.year + '年，', 1100, 240, 76, 940, BLACK, 'right');
    if (report.joined) p.label('你在' + dateText(report.joined) + '来到回车键', 1100, 482, 52, 1010, BLACK, 'right');
    if (report.together) p.label('今天是我们相遇的第' + report.together + '天', 1100, 605, 52, 1000, BLACK, 'right');
    ['很幸运', '我们能一起走过这一年，', '我们的朋友'].forEach((line, i) =>
        p.label(line, 1100, 910 + i * 74, 48, 980, BLACK, 'right'));
    if (media.signature) p.picture(media.signature, 790, 1120, 310, 128);
    else p.label(report.nickname, 1100, 1188, 60, 960, BLACK, 'right');
    if (media.avatar) p.picture(media.avatar, 962, 1350, 138, 138, true);
    p.label(report.bio, 920, 1450, 40, 800, BLACK, 'right');
}

export async function makePoster(page, report, media) {
    const ctx = uni.createCanvasContext(CANVAS_ID, page);
    const p = painter(ctx);
    p.rect(0, 0, WIDTH, HEIGHT, '#ffffff');
    if (report.total) {
        drawWork(p, report, media.signature);
        drawSummary(p, ctx, report, media);
    } else drawGreeting(p, report, media);
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('canvas timeout')), 10000);
        ctx.draw(false, () => { clearTimeout(timer); resolve(); });
    });
    const result = await exportShareCanvas({
        canvasId: CANVAS_ID, context: page, width: WIDTH, height: HEIGHT, fileType: 'png', scales: [1.5, 1]
    });
    return result.tempFilePath;
}
