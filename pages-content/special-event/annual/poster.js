import fontManager from '@/utils/fontManager.js';
import { exportShareCanvas } from '@/utils/shareCanvas.js';
import { timeline, dateText, timelineFont } from './layout.js';

export const CANVAS_ID = 'annualPoster';
export const WIDTH = 1242;
export const HEIGHT = 1660;
const BLACK = '#161414';
const OLIVE = '#809076';
const WORK_TOP = 14;
const WORK_HEIGHT = HEIGHT - 40;
const GRID_WIDTH = 310;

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

// Use the whole year when the printed grid or timeline cannot fit every work.
function onPaper(cards, limit) {
    if (cards.length <= limit) return cards;
    return Array.from({ length: limit }, (_, i) => cards[Math.round(i * (cards.length - 1) / (limit - 1))]);
}

function drawCard(p, card, nickname, signature, x, y, width, height) {
    const ink = card.fg || BLACK;
    const size = Math.min(width, height * 1.42);
    const inset = width * .075;
    const spacing = Math.min(height * .115, width * .145);
    const firstLine = height * .425 - spacing;
    p.rect(x, y, width, height, card.bg || '#f5f3ec', Math.min(width, height) * .052);
    p.label(card.title, x + inset, y + height * .14, size * .08, width * .86, ink);
    card.lines.forEach((line, n) => p.label(line, x + inset, y + firstLine + n * spacing, size * .062, width * .85, ink));
    if (signature) p.picture(signature, x + width * .67, y + height * .79, width * .26, height * .14);
    else p.label(nickname, x + width * .92, y + height * .86, size * .068, width * .84, ink, 'right');
}

// Date the large cards directly. Short stacks leave space for the date above
// each card, while longer stacks use a rail alongside the corresponding work.
function drawFeatured(p, { cards, nickname, bio }, signature) {
    const count = cards.length;
    const above = count <= 3;
    const multiline = bio?.includes('\n');
    const available = above ? (multiline ? 1422 : 1480) : (multiline ? 1520 : WORK_HEIGHT);
    const stride = Math.min(1200, available / count);
    const top = above ? 90 + (available - stride * count) / 2 : WORK_TOP;
    const width = above ? 706 : Math.min(524, stride * 1.65);
    const rail = above ? 38 : width + 48;
    const height = above ? stride - 92 : stride - 18;
    p.rect(rail, top, 3, stride * count - (above ? 42 : 18), OLIVE);
    cards.forEach((card, i) => {
        const y = top + i * stride;
        const tick = above ? y : y + height * .39;
        p.rect(rail, tick, 22, 3, OLIVE);
        if (above) {
            p.label(dateText(card.date), 82, tick, count === 1 ? 38 : 32, 620, OLIVE, 'left', timelineFont, 600);
        } else {
            p.label(dateText(card.date), rail + 32, tick, 25, 808 - rail, OLIVE, 'left', timelineFont, 600);
            p.label(card.title, rail + 32, tick + 50, 28, 808 - rail, '#333', 'left', timelineFont);
        }
        drawCard(p, card, nickname, signature, above ? 82 : 18, above ? y + 50 : y, width, height);
    });
}

function drawWork(p, report, signature) {
    const { cards, nickname } = report;
    if (cards.length <= 6) return drawFeatured(p, report, signature);
    // With narrower columns we can fit proportionally more rows as well.
    const singleColumnRows = Math.ceil(WORK_HEIGHT / GRID_WIDTH);
    const cols = Math.min(6, Math.ceil(Math.sqrt(cards.length / singleColumnRows)));
    const selection = onPaper(cards, singleColumnRows * cols * cols);
    const minRows = Math.ceil(selection.length / cols);
    // A single timeline column frees up more width for the two-column grid.
    const gridWidth = cols === 2 ? Math.max(GRID_WIDTH, Math.min(534, WORK_HEIGHT * 1.86 / minRows)) : GRID_WIDTH;
    const pitch = gridWidth / cols;
    const gap = pitch * .044;
    const width = pitch - gap;
    // Fill down the left columns first, keeping the last one at least half full.
    const preferredRows = Math.round(WORK_HEIGHT / (pitch * 1.2));
    const rows = cols === 2 ? minRows : Math.max(minRows,
        Math.min(preferredRows, Math.floor(selection.length / (cols - .5))));
    const stride = Math.min(pitch * (cols === 2 ? 1.54 : 1.22), (WORK_HEIGHT + gap) / rows);
    const height = stride - gap;
    selection.forEach((card, i) => {
        const x = 10 + Math.floor(i / rows) * pitch;
        const y = WORK_TOP + (i % rows) * stride;
        drawCard(p, card, nickname, signature, x, y, width, height);
    });
    drawTimeline(p, report, gridWidth + 42);
}

function drawTimeline(p, report, left) {
    const list = onPaper(report.cards, 114);
    const columns = list.length < 21 ? 1 : 2;
    // Measure in ems so line spacing can absorb spare height without stretching the type.
    const width = 874 - left;
    const track = timeline(list, width, WORK_HEIGHT, columns, 1);
    const bottom = columns === 1 && report.bio ? (report.bio.includes('\n') ? 1450 : 1530) : WORK_HEIGHT - 14;
    const step = Math.min(columns === 1 ? 68 : 29, bottom / track.height);
    const font = Math.min(columns === 1 ? 29 : 18, step);
    // A long bio can reach into the bottom of the second column.
    const rightEnd = track.headings[track.headings.length - 1].bottom;
    const rightStep = report.bio ? Math.min(step, 1450 / rightEnd) : step;
    const yAt = point => WORK_TOP + point.y * (point.x ? rightStep : step);
    track.headings.forEach(h => {
        const x = h.x + left;
        const y = yAt(h);
        p.rect(x, y + font * .55, 2.1, (h.bottom - h.y) * (h.x ? rightStep : step), OLIVE);
        p.rect(x, y + font * .55, 13, 2.1, OLIVE);
        p.label(h.label, x + 24, y + font * .56, font, 225, OLIVE, 'left', timelineFont, 600);
    });
    track.positions.forEach((pos, i) => {
        const x = pos.x + left + 27;
        const w = width / columns - 47;
        const y = yAt(pos);
        p.label(pos.day, x, y + font * .38, font * .85, w, '#999', 'left', timelineFont);
        p.label(list[i].title, x, y + font * 1.62, font, w, '#333', 'left', timelineFont);
    });
}

function drawSummary(p, ctx, report, media) {
    const right = (str, y, size = 34, width = 344) => p.label(str, 1208, y, size, width, BLACK, 'right');
    const { total, year, month, days, color, swatch, cloud } = report;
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
        if (swatch.line) {
            right(swatch.name, 898, 26);
            p.rect(864, 932, 344, 60, color, 10);
            const size = Math.min(23, Math.floor(306 / swatch.line.length));
            p.label(swatch.line, 880, 962, size, 312, swatch.textColor);
        } else {
            p.rect(1120, 896, 88, 40, '#deded8', 6);
            p.rect(1122, 898, 84, 36, color, 5);
            p.label(swatch.name, 1101, 917, 23, 236, BLACK, 'right');
        }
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
