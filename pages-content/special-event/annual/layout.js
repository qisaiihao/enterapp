import { colorPalettes } from '@/utils/colorPalettes.js';

export const greens = ['#e2e8d9', '#c0d2a9', '#99b782', '#708f5a', '#4b6942'];
// TimelineView uses the platform UI font. Keep it separate from the surrounding poetry.
export const timelineFont = 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
export const dateText = date => date ? date.split('-').map((part, i) => Number(part) + '年月日'[i]).join('') : '';

export function inkName(bg) {
    const palette = colorPalettes.find(item => item.colors.some(c => c.backgroundColor.toUpperCase() === bg));
    return palette?.name || '';
}

// The same ordered titles move between the timeline and the cards. Break columns
// on a date boundary whenever possible, and repeat the month after a break.
export function timeline(cards, width, height, columns, em) {
    const row = em * 3.05;
    const heading = em * 2.25;
    const length = cards.reduce((sum, c, i) =>
        sum + row + (c.date.slice(0, 7) !== cards[i - 1]?.date.slice(0, 7) ? heading : 0), 0);
    const limit = columns > 1 ? Math.max(Math.min(height, length / columns + heading + row), length / columns) : length;
    const headings = [];
    const positions = [];
    let col = 0;
    let top = 0;
    let month = '';
    cards.forEach((card, i) => {
        const next = card.date.slice(0, 7);
        if (col < columns - 1 && top + row + (month === next ? 0 : heading) > limit) {
            col++;
            top = 0;
            month = '';
        }
        const x = width * col / columns;
        const newMonth = month !== next;
        if (newMonth) {
            headings.push({ x, y: top, label: next.slice(0, 4) + '年' + Number(next.slice(-2)) + '月' });
            top += heading;
            month = next;
        }
        const day = newMonth || cards[i - 1].date !== card.date ? card.date.slice(-2) + '日' : '';
        positions.push({ x, y: top, day });
        top += row;
        headings[headings.length - 1].bottom = top;
    });
    return { headings, positions, height: Math.max(0, ...headings.map(item => item.bottom)) };
}
