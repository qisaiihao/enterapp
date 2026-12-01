package uts.sdk.modules.poemWidget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class PoemWidgetVerseViews {
    private static final float MINIMUM_TEXT_SCALE = 0.85f;
    private static final int MAX_SIZE_VARIANTS = 16;
    private static final int MAX_TOTAL_PIXELS = 140_000;

    private final RemoteViews base;
    private final String excerpt;
    private final PoemWidgetVerse verse;
    private final String author;
    private final boolean wide;
    private final boolean canAdvance;
    private final Typeface typeface;
    private final int foreground;
    private final TextPaint preferredPaint;
    private final TextPaint authorPaint;
    private final float density;
    private final float defaultWidth;
    private final float defaultHeight;
    private final float lineSpacingAdd;
    private final int horizontalPadding;
    private final int heightWithoutPoem;
    private final int maxLines;
    private final int iconAndGapWidth;
    private final int nextReserveWidth;
    private final int footerHeight;

    PoemWidgetVerseViews(Context context, RemoteViews base, String excerpt, PoemWidgetVerse verse,
                         boolean wide, String author, boolean canAdvance, int foreground) {
        Resources resources = context.getResources();
        this.base = base;
        this.excerpt = excerpt == null ? "" : excerpt;
        this.verse = verse;
        this.author = author == null ? "" : author;
        this.wide = wide;
        this.canAdvance = canAdvance;
        this.foreground = foreground;
        this.typeface = PoemWidgetGraphics.font(context);
        this.density = resources.getDisplayMetrics().density;
        this.defaultWidth = resources.getDimension(R.dimen.poem_widget_min_width) / density;
        this.defaultHeight = resources.getDimension(wide ? R.dimen.poem_widget_wide_min_height
            : R.dimen.poem_widget_compact_min_height) / density;
        this.lineSpacingAdd = resources.getDimension(R.dimen.poem_widget_line_spacing);
        this.horizontalPadding = 2 * resources.getDimensionPixelSize(R.dimen.poem_widget_horizontal_padding);
        int topPadding = resources.getDimensionPixelSize(wide ? R.dimen.poem_widget_wide_vertical_padding
            : R.dimen.poem_widget_compact_vertical_padding);
        int bottomPadding = resources.getDimensionPixelSize(wide ? R.dimen.poem_widget_wide_bottom_padding
            : R.dimen.poem_widget_compact_vertical_padding);
        this.footerHeight = wide ? resources.getDimensionPixelSize(R.dimen.poem_widget_footer_height) : 0;
        int attributionGap = wide ? resources.getDimensionPixelSize(R.dimen.poem_widget_attribution_gap) : 0;
        this.heightWithoutPoem = topPadding + bottomPadding + footerHeight + attributionGap;
        this.maxLines = wide ? 4 : 2;
        this.iconAndGapWidth = resources.getDimensionPixelSize(R.dimen.poem_widget_icon_size)
            + Math.round(7f * density);
        this.nextReserveWidth = resources.getDimensionPixelSize(R.dimen.poem_widget_next_button_width)
            + Math.round(6f * density);

        float preferredSize = resources.getDimensionPixelSize(wide ? R.dimen.poem_widget_wide_text_size
            : R.dimen.poem_widget_compact_text_size);
        this.preferredPaint = PoemWidgetGraphics.createTextPaint(typeface, preferredSize, foreground);
        float authorSize = resources.getDimensionPixelSize(R.dimen.poem_widget_attribution_text_size);
        this.authorPaint = PoemWidgetGraphics.createTextPaint(typeface, authorSize, foreground);
    }

    @SuppressWarnings("deprecation")
    RemoteViews forOptions(Bundle options) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty() && sizes.size() <= MAX_SIZE_VARIANTS) {
                List<SizeF> valid = new ArrayList<>();
                for (SizeF size : sizes) {
                    if (size.getWidth() > 0 && size.getHeight() > 0) {
                        valid.add(size);
                    }
                }
                if (!valid.isEmpty()) {
                    int budget = Math.max(24_000, MAX_TOTAL_PIXELS / valid.size());
                    Map<SizeF, RemoteViews> views = new LinkedHashMap<>();
                    for (SizeF size : valid) {
                        views.put(size, atSize(size.getWidth(), size.getHeight(), budget));
                    }
                    return new RemoteViews(views);
                }
            }
        }

        float minWidth = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, defaultWidth);
        float maxWidth = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, minWidth);
        float minHeight = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, defaultHeight);
        float maxHeight = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, minHeight);
        boolean single = minWidth == maxWidth && minHeight == maxHeight;
        int budget = single ? MAX_TOTAL_PIXELS : MAX_TOTAL_PIXELS / 2;
        RemoteViews portrait = atSize(minWidth, maxHeight, budget);
        return single ? portrait : new RemoteViews(atSize(maxWidth, minHeight, budget), portrait);
    }

    private static float positiveSize(Bundle options, String key, float fallback) {
        int value = options.getInt(key);
        return value > 0 ? value : fallback;
    }

    private RemoteViews atSize(float widthDp, float heightDp, int pixelBudget) {
        int width = Math.max(1, (int) (widthDp * density) - horizontalPadding - (int) Math.ceil(density));
        int height = Math.max(1, (int) (heightDp * density) - heightWithoutPoem);

        int excerptBudget = wide && !author.isEmpty() ? (int) (pixelBudget * 0.82f) : pixelBudget;
        int authorBudget = Math.max(8_000, pixelBudget - excerptBudget);

        StaticLayout excerptLayout = buildExcerptLayout(width, height);
        Bitmap excerptBitmap = excerptLayout == null ? null
            : PoemWidgetGraphics.renderLayout(excerptLayout, width, height, density, excerptBudget);

        RemoteViews views = base.clone();
        if (excerptBitmap != null) {
            views.setImageViewBitmap(R.id.poem_widget_excerpt, excerptBitmap);
            views.setViewVisibility(R.id.poem_widget_excerpt, View.VISIBLE);
        } else {
            views.setViewVisibility(R.id.poem_widget_excerpt, View.INVISIBLE);
        }
        views.setContentDescription(R.id.poem_widget_excerpt, excerpt);

        if (wide) {
            if (!author.isEmpty()) {
                int trailing = canAdvance ? nextReserveWidth : 0;
                int authorWidth = Math.max(1, width - iconAndGapWidth - trailing);
                StaticLayout authorLayout = PoemWidgetGraphics.buildLayout(author, authorPaint, authorWidth, 1, 0f, true);
                Bitmap authorBitmap = PoemWidgetGraphics.renderLayout(
                    authorLayout, authorWidth, Math.max(1, footerHeight), density, authorBudget);
                if (authorBitmap != null) {
                    views.setImageViewBitmap(R.id.poem_widget_attribution, authorBitmap);
                    views.setViewVisibility(R.id.poem_widget_attribution, View.VISIBLE);
                } else {
                    views.setViewVisibility(R.id.poem_widget_attribution, View.INVISIBLE);
                }
                views.setContentDescription(R.id.poem_widget_attribution, author);
            } else {
                views.setViewVisibility(R.id.poem_widget_attribution, View.INVISIBLE);
                views.setContentDescription(R.id.poem_widget_attribution, "");
            }
        }
        return views;
    }

    private StaticLayout buildExcerptLayout(int width, int height) {
        if (excerpt.isEmpty()) return null;
        if (verse != null) {
            return buildVerseLayout(width, height);
        }
        return buildGeneralLayout(width, height);
    }

    private StaticLayout buildVerseLayout(int width, int height) {
        List<String> rows = verse.rows(width / MINIMUM_TEXT_SCALE, preferredPaint::measureText, maxLines);
        if (rows.isEmpty()) return buildGeneralLayout(width, height);
        float widest = 1f;
        for (String row : rows) widest = Math.max(widest, preferredPaint.measureText(row));

        float lineHeight = Math.max(1f, preferredPaint.getFontMetricsInt(null));
        float scale = Math.min(1f, Math.min(width / widest, height / lineHeight));
        TextPaint paint = PoemWidgetGraphics.createTextPaint(
            typeface, Math.max(1f, preferredPaint.getTextSize() * scale), foreground);

        String text = rows.get(0);
        StaticLayout best = PoemWidgetGraphics.buildLayout(text, paint, width, 1, lineSpacingAdd, true);
        for (int i = 1; i < rows.size(); i++) {
            String candidate = text + "\n" + rows.get(i);
            StaticLayout measured = PoemWidgetGraphics.buildLayout(candidate, paint, width, i + 1, lineSpacingAdd, false);
            if (measured.getHeight() > height || measured.getLineCount() != i + 1) break;
            text = candidate;
            best = measured;
        }
        return best;
    }

    private StaticLayout buildGeneralLayout(int width, int height) {
        TextPaint paint = preferredPaint;
        StaticLayout layout = PoemWidgetGraphics.buildLayout(excerpt, paint, width, maxLines, lineSpacingAdd, true);
        if (layout.getHeight() > height) {
            float targetScale = Math.max(MINIMUM_TEXT_SCALE, (float) height / Math.max(1, layout.getHeight()));
            paint = PoemWidgetGraphics.createTextPaint(
                typeface, Math.max(1f, preferredPaint.getTextSize() * targetScale), foreground);
            layout = PoemWidgetGraphics.buildLayout(excerpt, paint, width, maxLines, lineSpacingAdd, true);
            if (layout.getHeight() > height && targetScale > MINIMUM_TEXT_SCALE) {
                paint = PoemWidgetGraphics.createTextPaint(
                    typeface, Math.max(1f, preferredPaint.getTextSize() * MINIMUM_TEXT_SCALE), foreground);
                layout = PoemWidgetGraphics.buildLayout(excerpt, paint, width, maxLines, lineSpacingAdd, true);
            }
        }
        int allowedLines = Math.min(maxLines, layout.getLineCount());
        while (allowedLines > 1 && layout.getHeight() > height) {
            allowedLines--;
            layout = PoemWidgetGraphics.buildLayout(excerpt, paint, width, allowedLines, lineSpacingAdd, true);
        }
        return layout;
    }
}
