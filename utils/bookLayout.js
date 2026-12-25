/**
 * 书籍布局相关工具函数
 */

/**
 * 计算书籍高度
 * @param {string} name - 书籍名称
 * @returns {string} CSS样式字符串
 */
export function calcBookHeight(name) {
  try {
    const min = 120; // 最小高度rpx
    const perChar = 40; // 每个字增加的高度rpx（字体22rpx + 间距18rpx）
    const gap = 24;     // 上下内边距
    const len = (name || '').length;
    let height = min + perChar * (len > 2 ? len - 2 : 0) + gap;

    // 移除最大高度限制，让标题可以完全显示
    return `height: ${height}rpx;`;
  } catch (error) {
    console.warn('【bookLayout】计算书籍高度失败:', error, name);
    return 'height: 120rpx;';
  }
}

/**
 * 计算书架线的宽度
 * @param {number} bookCount - 书籍数量
 * @param {number} bookWidth - 单本书籍宽度 (rpx)
 * @param {number} extraWidth - 额外宽度 (rpx)
 * @returns {string} CSS宽度字符串
 */
export function calcShelfLineWidth(bookCount, bookWidth = 72, extraWidth = 50) {
  try {
    const count = Math.max(bookCount, 1);
    const width = count * bookWidth + extraWidth;
    return `${width}rpx`;
  } catch (error) {
    console.warn('【bookLayout】计算书架线宽度失败:', error, bookCount);
    return '122rpx';
  }
}
