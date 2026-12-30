/**
 * 分享图片 Canvas 绘制工具函数
 */

import fontManager from './fontManager.js';
import fileUrlCache from '@/cache/core/file-url.js';
import { getCreationLabel } from './poemCreation.js';
import { layoutPoemText, drawPoemTextLayout, layoutVerticalPoem, paginateVerticalPoem, drawVerticalPoemLayout } from './poemTypography.js';

// 兼容旧的 fontFamily ID 到 displayName 的映射
const LEGACY_FONT_MAP = {
    'Huiwen-mincho': '汇文明朝'
};

const signaturePreprocessCache = new Map();
const WATERMARK_WIDTH = 220;
const WATERMARK_HEIGHT = 180;
const WATERMARK_MARGIN = 24;

function isMiniProgramEnv() {
    return typeof wx !== 'undefined' && !!wx;
}

function isH5BrowserEnv() {
    return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function isCanvasSafeUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (/^(data:|blob:|file:|\/(?!\/))/i.test(url)) return true;
    if (!isH5BrowserEnv()) return false;
    try {
        const parsed = new URL(url, window.location.origin);
        return parsed.origin === window.location.origin;
    } catch (_) {
        return false;
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isCloudUrl(src) {
    return typeof src === 'string' && src.startsWith('cloud://');
}

function getImageInfoSafe(src) {
    // 【防御】cloud:// 协议 URL 在 H5 环境下无法被 uni.getImageInfo 处理，
    // 直接返回 null 避免框架内部抛出 filePath.indexOf 错误
    if (isCloudUrl(src)) {
        console.warn('[shareCanvas] getImageInfoSafe called with cloud:// URL, returning null', src);
        return Promise.resolve(null);
    }
    return new Promise((resolve) => {
        try {
            uni.getImageInfo({
                src,
                success: (res) => resolve(res || null),
                fail: () => resolve(null)
            });
        } catch (syncError) {
            // 防御 uni.getImageInfo 同步抛出异常（如框架内部对非标准 URL 调用 filePath.indexOf）
            console.warn('[shareCanvas] getImageInfoSafe sync error:', syncError);
            resolve(null);
        }
    }).catch(() => null);
}

function getCanvasImageFactory(target) {
    if (!target) return null;
    if (typeof target.createImage === 'function') {
        return () => target.createImage();
    }
    const canvas = target.canvas || target._canvas;
    if (canvas && typeof canvas.createImage === 'function') {
        return () => canvas.createImage();
    }
    if (isH5BrowserEnv() && typeof Image !== 'undefined') {
        return () => new Image();
    }
    return null;
}

function loadCanvasImage(target, src) {
    return new Promise((resolve, reject) => {
        const createImage = getCanvasImageFactory(target);
        if (!createImage) {
            reject(new Error('canvas image factory unavailable'));
            return;
        }

        let image = null;
        try {
            image = createImage();
        } catch (error) {
            reject(error);
            return;
        }

        if (!image) {
            reject(new Error('canvas image unavailable'));
            return;
        }

        image.onload = () => resolve(image);
        image.onerror = (error) => reject(error || new Error('canvas image load failed'));
        if (isH5BrowserEnv() && typeof image.crossOrigin !== 'undefined' && /^https?:\/\//i.test(src) && !isCanvasSafeUrl(src)) {
            image.crossOrigin = 'anonymous';
        }
        image.src = src;
    });
}

/**
 * 检测是否为传统 uni-app CanvasContext（有 draw() 缓冲方法但无原生 createImage）
 * H5 传统 CanvasContext 不支持直接传入 Image 元素绘制，
 * 否则框架在 ctx.draw() 冲刷缓冲区时会尝试从 Image 提取 path 并调用 indexOf 导致 TypeError
 */
function isLegacyCanvasContext(ctx) {
    if (!ctx) return false;
    // 原生 CanvasRenderingContext2D（小程序 2D canvas）有 createImage 方法
    // 传统 uni-app CanvasContext 有 draw() 缓冲方法但无 createImage
    return typeof ctx.draw === 'function' && typeof ctx.createImage !== 'function';
}

async function drawImageSource(ctx, src, x, y, width, height) {
    // 传统 uni-app CanvasContext：只能传入字符串路径，由框架内部加载图片
    if (isLegacyCanvasContext(ctx)) {
        ctx.drawImage(src, x, y, width, height);
        return;
    }
    // 原生 Canvas 上下文（小程序 2D canvas）：需手动加载 Image 后绘制
    if (getCanvasImageFactory(ctx)) {
        const image = await loadCanvasImage(ctx, src);
        ctx.drawImage(image, x, y, width, height);
        return;
    }
    ctx.drawImage(src, x, y, width, height);
}

async function resolveCloudUrl(url) {
    if (typeof url !== 'string' || !url.startsWith('cloud://')) return url;
    try {
        const tempUrl = await fileUrlCache.getTempUrl(url);
        if (tempUrl && tempUrl !== url) return tempUrl;
    } catch (_) {}
    return url;
}

async function fetchSignatureDataUrl(url) {
    if (isCloudUrl(url) || typeof fetch !== 'function') return '';
    try {
        const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
        if (!response.ok) return '';
        const blob = await response.blob();
        // uni-app 的传统 CanvasContext 接收图片路径字符串。
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch (_) {
        return '';
    }
}

async function prepareSignatureForCard(signatureUrl, { postId, loadSignatureFallback } = {}) {
    if (!signatureUrl || typeof signatureUrl !== 'string') return signatureUrl;

    // 【修复】将 cloud:// 签名 URL 转换为可访问的 HTTP 临时 URL，
    // 避免 uni.getImageInfo 在 H5 环境下因无法处理 cloud:// 协议而抛出 filePath.indexOf 错误
    const resolvedUrl = await resolveCloudUrl(signatureUrl);

    // 去底只在上传时执行：保留用户开关选择和已有透明笔画，分享时不重复抠图。
    const cacheKey = loadSignatureFallback ? `${postId}\n${resolvedUrl}` : resolvedUrl;
    if (signaturePreprocessCache.has(cacheKey)) {
        return signaturePreprocessCache.get(cacheKey);
    }

    const task = (async () => {
        if (isH5BrowserEnv()) {
            if (isCanvasSafeUrl(resolvedUrl)) return resolvedUrl;
            const dataUrl = await fetchSignatureDataUrl(resolvedUrl);
            if (dataUrl) return dataUrl;

            // 浏览器无法读取跨域响应时，通过帖子详情取得已保存的签名原图。
            const fallback = loadSignatureFallback && await loadSignatureFallback();
            return /^data:image\/(?:png|jpeg|webp);base64,/.test(fallback) ? fallback : resolvedUrl;
        }

        if (!isMiniProgramEnv()) return resolvedUrl;
        const info = await getImageInfoSafe(resolvedUrl);
        return (info && (info.path || info.tempFilePath)) || resolvedUrl;
    })().catch(() => resolvedUrl);

    // 仅缓存资源转换，限制长会话占用。
    if (signaturePreprocessCache.size >= 32) signaturePreprocessCache.delete(signaturePreprocessCache.keys().next().value);
    signaturePreprocessCache.set(cacheKey, task);
    const prepared = await task;
    if (isH5BrowserEnv() && !isCanvasSafeUrl(prepared) && signaturePreprocessCache.get(cacheKey) === task) {
        signaturePreprocessCache.delete(cacheKey);
    }
    return prepared;
}

/**
 * 获取字体的显示名称（用于 Canvas）
 * 统一使用 displayName，兼容旧的 fontFamily ID
 */
function getFontDisplayName(fontFamily) {
    return LEGACY_FONT_MAP[fontFamily] || fontFamily;
}

function quoteFontFamily(fontFamily) {
    if (!fontFamily) return '';
    return `"${String(fontFamily).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function getRuntimeFontFamily(fontFamily) {
    if (fontManager && typeof fontManager.getRuntimeFontFamily === 'function') {
        return fontManager.getRuntimeFontFamily(fontFamily);
    }
    return LEGACY_FONT_MAP[fontFamily] || fontFamily;
}

function resolveShareCanvasFontFamily(fontFamily) {
    if (!fontFamily || fontFamily === 'system') {
        return 'sans-serif';
    }

    const fontDisplayName = getFontDisplayName(fontFamily);
    const runtimeFamily = getRuntimeFontFamily(fontFamily);
    // Canvas 绘制统一使用 runtimeFamily（如 "Huiwen-mincho"），
    // 该字体名由 fontManager 通过 FontFace API 从本地静态文件加载，
    // 而非从云存储下载。小程序也通过 uni.loadFontFace 加载同名。
    return quoteFontFamily(runtimeFamily || fontDisplayName) || 'sans-serif';
}

/**
 * 异步绘制网络图片到 Canvas
 * @param {Object} ctx - Canvas 上下文
 * @param {string} url - 图片 URL
 * @param {number} x - x 坐标
 * @param {number} y - y 坐标
 * @param {number} fixedWidth - 固定宽度
 * @param {Object} [imageInfo] - 布局阶段已取得的图片尺寸和本地路径
 * @returns {Promise<{width: number, height: number}>}
 */
async function drawImageAsync(ctx, url, x, y, fixedWidth, imageInfo) {
    if (!url || typeof url !== 'string') {
        throw new Error('invalid image url');
    }

    // 【防御】cloud:// 协议 URL 无法被 uni.getImageInfo 处理（H5 环境），提前拒绝
    if (isCloudUrl(url)) {
        throw new Error('cloud:// URL is not supported for canvas drawing, use a resolved HTTP URL instead');
    }

    const res = imageInfo || await new Promise((resolve, reject) => {
        uni.getImageInfo({
            src: url,
            success: resolve,
            fail: reject
        });
    });

    // 【防御】确保 drawPath 是字符串，防止框架内部因非字符串路径抛出 filePath.indexOf 错误
    const rawPath = res.path || res.tempFilePath;
    const drawPath = (typeof rawPath === 'string' ? rawPath : url);
    if (!drawPath || typeof drawPath !== 'string') {
        throw new Error('invalid draw path');
    }
    if (isH5BrowserEnv() && !isCanvasSafeUrl(drawPath)) {
        throw new Error('H5 cross-origin image would taint canvas');
    }

    const scale = fixedWidth / res.width;
    const drawWidth = fixedWidth;
    const drawHeight = res.height * scale;
    await drawImageSource(ctx, drawPath, x, y, drawWidth, drawHeight);
    return { width: drawWidth, height: drawHeight };
}

/**
 * 计算文字实际行数
 * @param {Object} ctx - Canvas 上下文
 * @param {string} text - 文本
 * @param {number} maxWidth - 最大宽度
 * @param {number} fontSize - 字体大小
 * @param {string} fontFamily - 字体
 * @returns {number}
 */
function calculateActualLines(ctx, text, maxWidth, fontSize, fontFamily = '"Huiwen-mincho"') {
    ctx.font = `${fontSize}px ${fontFamily}`;
    const lines = text.split('\n');
    let actualLineCount = 0;

    lines.forEach(line => {
        if (!line.trim()) {
            actualLineCount += 0.5;
            return;
        }
        const textWidth = ctx.measureText ? ctx.measureText(line).width : line.length * fontSize * 0.6;
        if (textWidth <= maxWidth) {
            actualLineCount += 1;
        } else {
            actualLineCount += Math.ceil(textWidth / maxWidth);
        }
    });

    return actualLineCount;
}

/**
 * 文字换行处理
 * @param {Object} ctx - Canvas 上下文
 * @param {string} text - 文本
 * @param {number} maxWidth - 最大宽度
 * @param {number} fontSize - 字体大小
 * @param {string} fontFamily - 字体
 * @returns {string[]}
 */
function wrapText(ctx, text, maxWidth, fontSize, fontFamily = '"Huiwen-mincho"') {
    ctx.font = `${fontSize}px ${fontFamily}`;
    const optimizedText = preventShortLineBreak(text);
    const originalLines = optimizedText.split('\n');
    const wrappedLines = [];

    originalLines.forEach(line => {
        if (!line.trim()) {
            wrappedLines.push('');
            return;
        }

        const textWidth = ctx.measureText ? ctx.measureText(line).width : line.length * fontSize * 0.6;
        if (textWidth <= maxWidth) {
            wrappedLines.push(line);
        } else {
            // 按字符拆分
            let currentLine = '';
            for (let i = 0; i < line.length; i++) {
                const char = line[i];
                const testLine = currentLine + char;
                const testWidth = ctx.measureText ? ctx.measureText(testLine).width : testLine.length * fontSize * 0.6;
                // 优化：给Canvas文本测量增加5%的容错，避免过于保守的换行
                if (testWidth > maxWidth * 0.95 && currentLine) {
                    wrappedLines.push(currentLine);
                    currentLine = char;
                } else {
                    currentLine = testLine;
                }
            }
            if (currentLine) wrappedLines.push(currentLine);
        }
    });

    return wrappedLines;
}

/**
 * 防止单字换行的中文排版优化
 * @param {string} text - 原文本
 * @returns {string}
 */
function preventShortLineBreak(text) {
    if (!text) return '';
    // 在标点前添加零宽空格防止单字换行
    return text.replace(/([，。！？、：；""''）】」》])/g, '\u200B$1');
}

/**
 * 绘制圆角矩形
 * @param {Object} ctx - Canvas 上下文
 * @param {number} x - x 坐标
 * @param {number} y - y 坐标
 * @param {number} width - 宽度
 * @param {number} height - 高度
 * @param {number} radius - 圆角半径
 */
function drawRoundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.arcTo(x + width, y, x + width, y + radius, radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
    ctx.lineTo(x + radius, y + height);
    ctx.arcTo(x, y + height, x, y + height - radius, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.closePath();
}

/**
 * 绘制多行文字
 * @param {Object} ctx - Canvas 上下文
 * @param {string[]} lines - 行数组
 * @param {number} x - x 坐标
 * @param {number} startY - 起始 y 坐标
 * @param {number} lineHeight - 行高
 * @param {string} color - 颜色
 * @returns {number} 结束 y 坐标
 */
function drawMultiLineText(ctx, lines, x, startY, lineHeight, color = '#333') {
    ctx.setFillStyle(color);
    let y = startY;
    lines.forEach(line => {
        ctx.fillText(line, x, y);
        y += lineHeight;
    });
    return y;
}

/**
 * 加载字体
 * @param {string} family - 字体名
 * @param {string} source - 字体源
 * @returns {Promise<boolean>}
 */
function loadFont(family, source) {
    return new Promise((resolve) => {
        uni.loadFontFace({
            family,
            source,
            success: () => resolve(true),
            fail: () => resolve(false)
        });
    });
}

/**
 * 导出 Canvas 为图片
 * @param {string} canvasId - Canvas ID
 * @param {Object} context - 组件上下文
 * @param {number} width - 宽度
 * @param {number} height - 高度
 * @returns {Promise<string>}
 */
function canvasToTempFile(canvasId, context, width, height, options = {}) {
    const destScale = Math.max(1, Number(options.destScale || 2));
    const fileType = options.fileType || 'jpg';
    const quality = typeof options.quality === 'number' ? options.quality : 0.9;
    const canvas = options.canvas || null;

    return new Promise((resolve, reject) => {
        if (canvas) {
            const exportOptions = {
                x: 0,
                y: 0,
                width,
                height,
                destWidth: Math.max(1, Math.round(width * destScale)),
                destHeight: Math.max(1, Math.round(height * destScale)),
                fileType,
                quality,
                success: (res) => resolve((res && (res.tempFilePath || res.filePath)) || ''),
                fail: (err) => reject(err)
            };

            if (typeof canvas.toTempFilePath === 'function') {
                canvas.toTempFilePath(exportOptions);
                return;
            }

            if (typeof wx !== 'undefined' && wx.canvasToTempFilePath) {
                wx.canvasToTempFilePath({
                    canvas,
                    ...exportOptions
                });
                return;
            }

            reject(new Error('canvas node export unavailable'));
            return;
        }

        uni.canvasToTempFilePath({
            canvasId,
            x: 0,
            y: 0,
            width,
            height,
            destWidth: Math.max(1, Math.round(width * destScale)),
            destHeight: Math.max(1, Math.round(height * destScale)),
            fileType,
            quality,
            success: (res) => resolve(res.tempFilePath),
            fail: (err) => reject(err)
        }, context);
    });
}

/**
 * Export share canvas with retry scales for mini-program reliability.
 * @param {Object} options
 * @returns {Promise<{tempFilePath: string, scale: number}>}
 */
async function exportShareCanvas(options) {
    const {
        canvasId,
        context,
        canvas,
        width,
        height,
        fileType = 'jpg',
        quality = 0.9,
        scales = [2, 2, 1.5, 1],
        retryDelayMs = 120
    } = options || {};

    let lastError = null;
    for (let i = 0; i < scales.length; i++) {
        const scale = scales[i];
        try {
            const tempFilePath = await canvasToTempFile(canvasId, context, width, height, {
                canvas,
                destScale: scale,
                fileType,
                quality
            });
            return { tempFilePath, scale };
        } catch (err) {
            lastError = err;
            console.warn('[shareCanvas] export retry failed', { scale, err });
            if (i < scales.length - 1 && retryDelayMs > 0) {
                await sleep(retryDelayMs);
            }
        }
    }

    throw (lastError || new Error('canvas export failed'));
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

/**
 * 绘制右下角水印
 */
function drawCornerWatermark(ctx, canvasWidth, canvasHeight) {
    const margin = WATERMARK_MARGIN;
    const w = WATERMARK_WIDTH;
    const h = WATERMARK_HEIGHT;
    const stepX = 0.55;
    const stepY = 0.60;
    const x0 = canvasWidth - w - margin;
    const y0 = canvasHeight - h - margin;
    const lineWidth = 1.5;
    const strokeColor = 'rgba(0,0,0,0.16)';
    const textColor = 'rgba(0,0,0,0.22)';
    const sx = x0 + w * stepX;
    const sy = y0 + h * stepY;
    
    ctx.save();
    try {
        if (ctx.setLineWidth) ctx.setLineWidth(lineWidth); else ctx.lineWidth = lineWidth;
        if (ctx.setStrokeStyle) ctx.setStrokeStyle(strokeColor); else ctx.strokeStyle = strokeColor;
        // 顶边
        ctx.beginPath();
        ctx.moveTo(sx, y0);
        ctx.lineTo(x0 + w, y0);
        ctx.stroke();
        // 左边
        ctx.beginPath();
        ctx.moveTo(x0, sy);
        ctx.lineTo(x0, y0 + h);
        ctx.stroke();
        // 内横线
        ctx.beginPath();
        ctx.moveTo(x0, sy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        // 内竖线
        ctx.beginPath();
        ctx.moveTo(sx, y0);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        // 小字"poementer"
        try {
            const inset = 12;
            if (ctx.setFillStyle) ctx.setFillStyle(textColor); else ctx.fillStyle = textColor;
            const fontPx = 18;
            try { ctx.font = `${fontPx}px "Huiwen-mincho"`; } catch (_) {}
            if (ctx.setFontSize) ctx.setFontSize(fontPx);
            if (ctx.setTextAlign) ctx.setTextAlign('left'); else ctx.textAlign = 'left';
            ctx.fillText('poementer', x0 + inset, y0 + h - inset);
        } catch (_) {}
    } finally { ctx.restore(); }
}

/**
 * 计算分享卡片所需高度
 * @param {Object} options - 配置项
 * @returns {Promise<{canvasHeight: number, processedLines: string[], titleHeight: number, signatureDrawHeight: number}>}
 */
async function calculateShareCardHeight(options) {
    const {
        measureCtx,
        post,
        shareConfig,
        canvasWidth = 750,
        shouldShowSignature = true,
        loadSignatureFallback
    } = options;

    const baseFontSize = shareConfig.fontSize || (post.poemFontSize ? Math.round(38 * post.poemFontSize / 14) : 38);
    const fontScale = shareConfig.fontScale || 1.0;
    const fontSize = Math.round(baseFontSize * fontScale);
    const lineHeight = Math.round(fontSize * 1.26);
    const fontFamily = shareConfig.fontFamily || '汇文明朝';
    
    const actualFontFamily = resolveShareCanvasFontFamily(fontFamily);
    console.log('【shareCanvas】当前端使用字体:', actualFontFamily);

    const textPadding = 60;
    const textTopPadding = 80;
    const textBottomPadding = 60;

    const baseTitleFontSize = shareConfig.titleFontSize || Math.round(baseFontSize * 1.21);
    const titleFontSize = Math.round(baseTitleFontSize * fontScale);
    const titleLineHeight = Math.round(titleFontSize * 1.22);
    const titleBottomSpacing = Math.round(fontSize * 0.84);

    const textAreaWidth = canvasWidth - 120;
    const content = post.content || '';

    if (measureCtx) {
        measureCtx.font = fontSize + 'px ' + actualFontFamily;
    }

    // 计算正文行数和高度
    const verticalLayout = post.poemVertical === true
        ? paginateVerticalPoem(layoutVerticalPoem(content, post.poemTextStyles, fontSize, post.poemFontSize), textAreaWidth, fontSize)
        : null;
    const processedLines = verticalLayout ? [] : wrapText(measureCtx, content, textAreaWidth, fontSize, actualFontFamily);
    const styledLines = !verticalLayout && post.poemTextStyles?.length
        ? layoutPoemText(measureCtx, content, post.poemTextStyles, fontSize, post.poemFontSize, textAreaWidth, actualFontFamily)
        : null;
    const wrappedContentHeight = verticalLayout ? verticalLayout.height : styledLines
        ? styledLines.reduce((height, line) => height + line.before + line.lineHeight + line.after, 0)
        : processedLines.reduce((h, line) => h + (line && line.trim() ? lineHeight : lineHeight * 0.5), 0);
    const contentHeight = Math.max(wrappedContentHeight, 200);
    const creationFontSize = Math.round(fontSize * 0.58);
    const creationLineHeight = Math.round(creationFontSize * 1.8);
    const creationLabel = getCreationLabel(post);
    const creationLines = creationLabel ? wrapText(measureCtx, creationLabel, textAreaWidth, creationFontSize, actualFontFamily) : [];
    const creationHeight = creationLines.length ? 32 + creationLines.length * creationLineHeight : 0;

    // 计算标题高度
    let actualTitleHeight = titleLineHeight + 20;
    if (post.title) {
        const titleLines = wrapText(measureCtx, post.title, textAreaWidth, titleFontSize, actualFontFamily);
        const titleLinesCount = titleLines.filter(line => line.trim()).length;
        if (titleLinesCount > 1) {
            actualTitleHeight = titleLinesCount * titleLineHeight + 20;
        }
    }
    const titleHeight = actualTitleHeight;

    // 计算签名高度
    const signatureTopGap = 40;
    const showSignatureImage = shouldShowSignature && post.authorSignature && shareConfig.signatureVisible !== false;
    const fixedSignatureWidth = Math.round(240 * (shareConfig.signatureSize || 100) / 100);
    const signatureTextFontSize = 28;
    let signatureDrawHeight = 0;
    let preparedSignatureUrl = '';
    let signatureImageInfo = null;
    
    if (showSignatureImage) {
        try {
            preparedSignatureUrl = await prepareSignatureForCard(post.authorSignature, { postId: post._id, loadSignatureFallback });
            const sigInfo = await getImageInfoSafe(preparedSignatureUrl || post.authorSignature);
            if (sigInfo && sigInfo.width > 0 && sigInfo.height > 0) {
                signatureImageInfo = sigInfo;
                const scale = fixedSignatureWidth / sigInfo.width;
                signatureDrawHeight = Math.max(1, Math.round(sigInfo.height * scale));
            } else {
                signatureDrawHeight = Math.round(fixedSignatureWidth * 0.42);
            }
        } catch (_) {
            signatureDrawHeight = Math.round(fixedSignatureWidth * 0.42);
        }
    }

    // 计算最终高度
    const isNonOriginalPoem = post.isPoem && post.isOriginal === false && post.author;
    const needsAuthorSpace = shouldShowSignature || isNonOriginalPoem;

    const hasAuthor = needsAuthorSpace && (post.authorName?.trim() || post.author?.trim());
    const authorHeight = showSignatureImage ? signatureTopGap + signatureDrawHeight
        : hasAuthor ? signatureTopGap + signatureTextFontSize : 0;
    const safetyMargin = Math.max(60, Math.ceil(lineHeight * 1.5));
    const bodyTop = textTopPadding + titleHeight + titleBottomSpacing;
    let finalCanvasHeight = bodyTop + contentHeight + creationHeight + authorHeight + textBottomPadding + 10 + safetyMargin;
    if (post.authorSignature && shouldShowSignature && authorHeight) {
        // 普通横排从首行基线起绘。短诗已有的留白可用于容纳右下角水印。
        const baselineOffset = verticalLayout || styledLines ? 0 : fontSize;
        const signatureBottom = bodyTop + baselineOffset + wrappedContentHeight + creationHeight + authorHeight;
        finalCanvasHeight = Math.max(finalCanvasHeight, signatureBottom + 20 + WATERMARK_HEIGHT + WATERMARK_MARGIN);
    }

    return {
        canvasHeight: Math.ceil(finalCanvasHeight),
        processedLines,
        styledLines,
        verticalLayout,
        creationLines,
        creationFontSize,
        creationLineHeight,
        titleHeight,
        signatureDrawHeight,
        fontSize,
        lineHeight,
        titleFontSize,
        titleLineHeight,
        titleBottomSpacing,
        actualFontFamily,
        textPadding,
        textTopPadding,
        textBottomPadding,
        textAreaWidth,
        signatureTopGap,
        fixedSignatureWidth,
        signatureTextFontSize,
        preparedSignatureUrl,
        signatureImageInfo
    };
}

// 个人设置使用距底边的 rpx，旧诗仍可使用按高度保存的 y 坐标。
function getSignaturePoint(layer, position) {
    const { canvasWidth, canvasHeight, width, height, defaultX, defaultY } = layer;
    if (!position) return { x: defaultX, y: defaultY };
    const gap = 12;
    const maxX = canvasWidth - width;
    const maxY = canvasHeight - height;
    let x = Math.max(gap, Math.min(maxX - gap, position.x * maxX));
    const anchored = Number.isFinite(position.bottom);
    const top = anchored ? maxY - position.bottom * canvasWidth / 750 : position.y * maxY;
    let y = Math.max(gap, Math.min(maxY - gap, top));
    const left = maxX - WATERMARK_WIDTH - WATERMARK_MARGIN - gap;
    const above = maxY - WATERMARK_HEIGHT - WATERMARK_MARGIN - gap;
    if (x > left && y > above) {
        if (!anchored && x - left < y - above) x = left;
        else y = above;
    }
    return { x: Math.round(x), y: Math.round(y) };
}

/**
 * 绘制分享卡片内容
 * @param {Object} options - 配置项
 */
async function drawShareCardContent(options) {
    const {
        ctx,
        post,
        shareConfig,
        canvasWidth,
        canvasHeight,
        processedLines,
        styledLines,
        verticalLayout,
        titleHeight,
        creationLines = [],
        creationFontSize,
        creationLineHeight,
        signatureDrawHeight,
        fontSize,
        lineHeight,
        titleFontSize,
        titleLineHeight,
        titleBottomSpacing,
        actualFontFamily,
        textPadding,
        textTopPadding,
        textAreaWidth,
        signatureTopGap,
        fixedSignatureWidth,
        signatureTextFontSize,
        shouldShowSignature,
        preparedSignatureUrl,
        signatureImageInfo
    } = options;

    // 设置字体
    ctx.font = fontSize + 'px ' + actualFontFamily;

    // 【修复】先清空Canvas，确保没有残留
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    // 绘制圆角背景
    // 优先使用当前分享配置中的颜色，未设置时回退到帖子的原始颜色
    // 空字符串被视为无效值，会回退到下一个选项
    // 【调试】打印背景颜色来源，追踪颜色丢失问题
    const postBgColor = (post.backgroundColor && post.backgroundColor.trim()) || '';
    const configBgColor = (shareConfig.backgroundColor && shareConfig.backgroundColor.trim()) || '';
    const bgColor = configBgColor || postBgColor || '#a4c4bd';
    console.log('[shareCanvas] 背景颜色调试:', {
        postBgColorRaw: post.backgroundColor,
        postBgColor: postBgColor,
        shareConfigBgColorRaw: shareConfig.backgroundColor,
        configBgColor: configBgColor,
        finalBgColor: bgColor
    });
    ctx.setFillStyle(bgColor);
    drawRoundedRect(ctx, 0, 0, canvasWidth, canvasHeight, 15);
    ctx.fill();

    // 绘制文字内容
    const postTextColor = (post.textColor && post.textColor.trim()) || '';
    const configTextColor = (shareConfig.textColor && shareConfig.textColor.trim()) || '';
    const textColor = configTextColor || postTextColor || '#333333';
    ctx.setFillStyle(textColor);
    ctx.setTextAlign('left');

    // 绘制标题
    const title = post.title || '';
    if (title) {
        ctx.font = titleFontSize + 'px ' + actualFontFamily;
        ctx.setFillStyle(textColor);
        ctx.setTextAlign('left');

        const titleLines = wrapText(ctx, title, textAreaWidth, titleFontSize, actualFontFamily);
        let titleY = textTopPadding + titleFontSize;
        const titleX = textPadding;

        titleLines.forEach((line) => {
            if (line.trim()) {
                ctx.fillText(line, titleX, titleY);
                titleY += titleLineHeight;
            } else {
                titleY += titleLineHeight * 0.5;
            }
        });

        ctx.font = fontSize + 'px ' + actualFontFamily;
    }

    // 绘制正文
    let y = textTopPadding + titleHeight + titleBottomSpacing + fontSize;
    const x = textPadding;
    const drawTextSignature = (signatureName) => {
        const finalName = ((signatureName || '') + '').trim();
        if (!finalName) return;
        ctx.setTextAlign('right');
        ctx.setFillStyle(textColor);
        ctx.font = signatureTextFontSize + 'px ' + actualFontFamily;
        const textMargin = 48;
        const sigTextX = canvasWidth - textMargin;
        const sigTextY = Math.min(y + signatureTopGap + signatureTextFontSize, canvasHeight - textMargin);
        ctx.fillText(finalName, sigTextX, sigTextY);
        ctx.setTextAlign('left');
    };

    if (verticalLayout) {
        y = drawVerticalPoemLayout(ctx, verticalLayout, { x, top: y - fontSize, fontFamily: actualFontFamily, textColor });
    } else if (styledLines) {
        y = drawPoemTextLayout(ctx, styledLines, { x, top: y - fontSize, fontFamily: actualFontFamily, textColor });
    } else processedLines.forEach((line) => {
        if (line.trim()) {
            ctx.fillText(line, x, y);
            y += lineHeight;
        } else {
            y += lineHeight * 0.5;
        }
    });

    if (creationLines.length) {
        y += 32;
        ctx.font = creationFontSize + 'px ' + actualFontFamily;
        ctx.setTextAlign('right');
        ctx.setGlobalAlpha(0.65);
        creationLines.forEach(line => {
            ctx.fillText(line, canvasWidth - textPadding, y);
            y += creationLineHeight;
        });
        ctx.setGlobalAlpha(1);
        ctx.setTextAlign('left');
    }

    // 绘制签名
    if (shouldShowSignature && signatureDrawHeight > 0) {
        const layout = {
            canvasWidth, canvasHeight, width: fixedSignatureWidth, height: signatureDrawHeight,
            defaultX: canvasWidth - fixedSignatureWidth - 40,
            defaultY: Math.min(y + signatureTopGap, canvasHeight - signatureDrawHeight - 40)
        };
        const src = preparedSignatureUrl || post.authorSignature;
        const point = getSignaturePoint(layout, shareConfig.signaturePosition);
        try {
            await drawImageAsync(ctx, src, point.x, point.y, fixedSignatureWidth, signatureImageInfo);
        } catch (e) {
            console.warn('draw signature image failed, fallback to text signature', e);
            drawTextSignature(post.authorName || post.author);
        }
    } else if (shouldShowSignature) {
        drawTextSignature(post.authorName || post.author);
    } else if (post.isPoem && post.isOriginal === false && post.author) {
        drawTextSignature(post.author);
    }

    // 绘制水印
    try { drawCornerWatermark(ctx, canvasWidth, canvasHeight); } catch (e) { console.warn('draw watermark failed', e); }
}

const shareCanvas = {
    drawImageAsync,
    calculateActualLines,
    wrapText,
    preventShortLineBreak,
    drawRoundRect,
    drawRoundedRect,
    drawMultiLineText,
    loadFont,
    canvasToTempFile,
    exportShareCanvas,
    prepareSignatureForCard,
    drawCornerWatermark,
    calculateShareCardHeight,
    drawShareCardContent
};

export {
    drawImageAsync,
    calculateActualLines,
    wrapText,
    preventShortLineBreak,
    drawRoundRect,
    drawRoundedRect,
    drawMultiLineText,
    loadFont,
    canvasToTempFile,
    exportShareCanvas,
    prepareSignatureForCard,
    drawCornerWatermark,
    calculateShareCardHeight,
    drawShareCardContent
};

export default shareCanvas;

if (typeof module !== 'undefined' && module.exports) {
    module.exports = shareCanvas;
    module.exports.default = shareCanvas;
}
