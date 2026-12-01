package uts.sdk.modules.poemWidget;

import android.content.Context;
import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

final class PoemWidgetGraphics {
    private static final String CACHED_FONT_NAME = "poem-widget-huiwen-mincho.ttf";
    private static volatile Typeface cachedFont;
    private static volatile Bitmap cachedIcon;
    private static volatile int cachedIconSize;
    private static volatile int cachedIconDensity;

    private PoemWidgetGraphics() {}

    static Typeface font(Context context) {
        Typeface existing = cachedFont;
        if (existing != null) return existing;
        synchronized (PoemWidgetGraphics.class) {
            if (cachedFont != null) return cachedFont;
            Typeface loaded = loadFont(context);
            cachedFont = loaded != null ? loaded : Typeface.create("serif", Typeface.NORMAL);
            return cachedFont;
        }
    }

    private static Typeface loadFont(Context context) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return context.getResources().getFont(R.font.huiwen_mincho);
            }
            File cacheFile = new File(context.getCacheDir(), CACHED_FONT_NAME);
            if (!cacheFile.exists() || cacheFile.length() == 0) {
                File temp = new File(context.getCacheDir(), CACHED_FONT_NAME + ".tmp");
                try (InputStream in = context.getResources().openRawResource(R.font.huiwen_mincho);
                     FileOutputStream out = new FileOutputStream(temp)) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                }
                if (!temp.renameTo(cacheFile)) {
                    temp.delete();
                    return null;
                }
            }
            return Typeface.createFromFile(cacheFile);
        } catch (Throwable ignored) {
            return null;
        }
    }

    static Bitmap brandIcon(Context context) {
        Resources resources = context.getResources();
        int size = Math.max(1, resources.getDimensionPixelSize(R.dimen.poem_widget_icon_size));
        int densityDpi = resources.getDisplayMetrics().densityDpi;
        Bitmap existing = cachedIcon;
        if (existing != null && !existing.isRecycled() && cachedIconSize == size && cachedIconDensity == densityDpi) {
            return existing;
        }
        synchronized (PoemWidgetGraphics.class) {
            if (cachedIcon != null && !cachedIcon.isRecycled() && cachedIconSize == size && cachedIconDensity == densityDpi) {
                return cachedIcon;
            }
            Bitmap source = BitmapFactory.decodeResource(resources, R.drawable.poem_widget_icon);
            if (source == null || source.getWidth() <= 0 || source.getHeight() <= 0) return null;
            float radius = resources.getDimension(R.dimen.poem_widget_icon_radius);
            Bitmap output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            output.setDensity(densityDpi);
            Canvas canvas = new Canvas(output);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            BitmapShader shader = new BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            float scale = Math.max((float) size / source.getWidth(), (float) size / source.getHeight());
            float dx = (size - source.getWidth() * scale) * 0.5f;
            float dy = (size - source.getHeight() * scale) * 0.5f;
            Matrix matrix = new Matrix();
            matrix.setScale(scale, scale);
            matrix.postTranslate(dx, dy);
            shader.setLocalMatrix(matrix);
            paint.setShader(shader);
            canvas.drawRoundRect(new RectF(0, 0, size, size), radius, radius, paint);
            source.recycle();
            cachedIcon = output;
            cachedIconSize = size;
            cachedIconDensity = densityDpi;
            return output;
        }
    }

    static TextPaint createTextPaint(Typeface typeface, float textSizePx, int color) {
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        paint.setTypeface(typeface);
        paint.setTextSize(Math.max(1f, textSizePx));
        paint.setColor(color);
        return paint;
    }

    @SuppressWarnings("deprecation")
    static StaticLayout buildLayout(CharSequence text, TextPaint paint, int width, int maxLines,
                                    float lineSpacingAdd, boolean ellipsize) {
        int safeWidth = Math.max(1, width);
        int safeMaxLines = Math.max(1, maxLines);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            StaticLayout.Builder builder = StaticLayout.Builder.obtain(text, 0, text.length(), paint, safeWidth)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setLineSpacing(lineSpacingAdd, 1f)
                .setIncludePad(false)
                .setMaxLines(safeMaxLines);
            if (ellipsize) {
                builder.setEllipsize(TextUtils.TruncateAt.END);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                builder.setUseLineSpacingFromFallbacks(true);
            }
            return builder.build();
        }
        CharSequence content = ellipsize && safeMaxLines == 1
            ? TextUtils.ellipsize(text, paint, safeWidth, TextUtils.TruncateAt.END)
            : text;
        return new StaticLayout(content, paint, safeWidth, Layout.Alignment.ALIGN_NORMAL, 1f, lineSpacingAdd, false);
    }

    static Bitmap renderLayout(StaticLayout layout, int maxWidthPx, int maxHeightPx, float density, int maxPixels) {
        int lineCount = layout.getLineCount();
        if (lineCount <= 0) return null;
        float widest = 0f;
        for (int i = 0; i < lineCount; i++) {
            widest = Math.max(widest, layout.getLineWidth(i));
        }
        int contentWidth = Math.min(Math.max(1, maxWidthPx), Math.max(1, (int) Math.ceil(widest) + 2));
        int contentHeight = Math.min(Math.max(1, maxHeightPx), Math.max(1, layout.getHeight() + 2));
        float scale = 1f;
        long pixels = (long) contentWidth * contentHeight;
        if (maxPixels > 0 && pixels > maxPixels) {
            scale = Math.max(0.45f, (float) Math.sqrt((double) maxPixels / pixels));
        }
        int bitmapWidth = Math.max(1, Math.round(contentWidth * scale));
        int bitmapHeight = Math.max(1, Math.round(contentHeight * scale));
        Bitmap bitmap = Bitmap.createBitmap(bitmapWidth, bitmapHeight, Bitmap.Config.ARGB_8888);
        bitmap.setDensity(Math.max(120, Math.round(density * 160f * scale)));
        Canvas canvas = new Canvas(bitmap);
        if (scale < 0.999f) {
            canvas.scale(scale, scale);
        }
        layout.draw(canvas);
        return bitmap;
    }
}
