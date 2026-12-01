package uts.sdk.modules.poemWidget;

import android.appwidget.AppWidgetManager;
import android.content.res.Resources;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.util.SizeF;
import android.util.TypedValue;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class PoemWidgetVerseViews {
    private static final float MINIMUM_TEXT_SCALE = 0.85f;
    private static final int MAX_SIZE_VARIANTS = 16;

    private final RemoteViews base;
    private final PoemWidgetVerse verse;
    private final TextPaint preferredPaint;
    private final float density;
    private final float defaultWidth;
    private final float defaultHeight;
    private final int horizontalPadding;
    private final int heightWithoutPoem;
    private final int maxLines;

    PoemWidgetVerseViews(Resources resources, RemoteViews base, PoemWidgetVerse verse, boolean wide, String author) {
        this.base = base;
        this.verse = verse;
        density = resources.getDisplayMetrics().density;
        defaultWidth = resources.getDimension(R.dimen.poem_widget_min_width) / density;
        defaultHeight = resources.getDimension(wide ? R.dimen.poem_widget_wide_min_height
            : R.dimen.poem_widget_compact_min_height) / density;
        horizontalPadding = 2 * resources.getDimensionPixelSize(R.dimen.poem_widget_horizontal_padding);
        int verticalPadding = 2 * resources.getDimensionPixelSize(wide ? R.dimen.poem_widget_wide_vertical_padding
            : R.dimen.poem_widget_compact_vertical_padding);
        heightWithoutPoem = verticalPadding + (wide ? footerHeight(resources, author) : 0);
        maxLines = wide ? 4 : 2;
        preferredPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        preferredPaint.setTypeface(Typeface.create("serif", Typeface.NORMAL));
        preferredPaint.setTextSize(resources.getDimensionPixelSize(wide ? R.dimen.poem_widget_wide_text_size
            : R.dimen.poem_widget_compact_text_size));
    }

    @SuppressWarnings("deprecation")
    RemoteViews forOptions(Bundle options) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty() && sizes.size() <= MAX_SIZE_VARIANTS) {
                Map<SizeF, RemoteViews> views = new LinkedHashMap<>();
                for (SizeF size : sizes) {
                    if (size.getWidth() > 0 && size.getHeight() > 0) {
                        views.put(size, atSize(size.getWidth(), size.getHeight()));
                    }
                }
                if (!views.isEmpty()) return new RemoteViews(views);
            }
        }

        float minWidth = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, defaultWidth);
        float maxWidth = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, minWidth);
        float minHeight = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, defaultHeight);
        float maxHeight = positiveSize(options, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, minHeight);
        RemoteViews portrait = atSize(minWidth, maxHeight);
        return minWidth == maxWidth && minHeight == maxHeight ? portrait
            : new RemoteViews(atSize(maxWidth, minHeight), portrait);
    }

    private static float positiveSize(Bundle options, String key, float fallback) {
        int value = options.getInt(key);
        return value > 0 ? value : fallback;
    }

    @SuppressWarnings("deprecation")
    private RemoteViews atSize(float widthDp, float heightDp) {
        int width = Math.max(1, (int) (widthDp * density) - horizontalPadding - (int) Math.ceil(density));
        int height = Math.max(1, (int) (heightDp * density) - heightWithoutPoem);
        List<String> rows = verse.rows(width / MINIMUM_TEXT_SCALE, preferredPaint::measureText, maxLines);
        float widest = 1;
        for (String row : rows) widest = Math.max(widest, preferredPaint.measureText(row));

        TextPaint paint = new TextPaint(preferredPaint);
        float scale = Math.min(1, Math.min(width / widest, (float) height / paint.getFontMetricsInt(null)));
        paint.setTextSize(Math.max(1, paint.getTextSize() * scale));

        String text = rows.get(0);
        for (int i = 1; i < rows.size(); i++) {
            String candidate = text + "\n" + rows.get(i);
            StaticLayout measured = measure(candidate, paint, width);
            if (measured.getHeight() > height || measured.getLineCount() != i + 1) break;
            text = candidate;
        }

        RemoteViews views = base.clone();
        views.setTextViewTextSize(R.id.poem_widget_excerpt, TypedValue.COMPLEX_UNIT_PX, paint.getTextSize());
        views.setTextViewText(R.id.poem_widget_excerpt, text);
        return views;
    }

    private static int footerHeight(Resources resources, String author) {
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        paint.setTextSize(resources.getDimensionPixelSize(R.dimen.poem_widget_attribution_text_size));
        int width = Math.max(1, (int) Math.ceil(paint.measureText(author)));
        int authorHeight = measure(author, paint, width).getLineBottom(0);
        return Math.max(authorHeight, resources.getDimensionPixelSize(R.dimen.poem_widget_icon_size))
            + resources.getDimensionPixelSize(R.dimen.poem_widget_attribution_gap);
    }

    @SuppressWarnings("deprecation")
    private static StaticLayout measure(String text, TextPaint paint, int width) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            StaticLayout.Builder builder = StaticLayout.Builder.obtain(text, 0, text.length(), paint, width)
                .setIncludePad(false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) builder.setUseLineSpacingFromFallbacks(true);
            return builder.build();
        }
        return new StaticLayout(text, paint, width, Layout.Alignment.ALIGN_NORMAL, 1f, 0f, false);
    }
}
