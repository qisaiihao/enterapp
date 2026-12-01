package uts.sdk.modules.poemWidget;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class PoemWidgetVerse {
    private static final String HAN = "(?:\\p{sc=Han}\\p{M}*)";
    private static final Pattern CLAUSE = Pattern.compile("\\h*" + HAN
        + "{7}(?:\\h*[，。！？；、：,.!?;:…]+[”’」』）)]*|(?=\\h|$))");
    private static final Pattern WHITESPACE = Pattern.compile("\\h*");
    private static final Pattern LEADING_SPACE = Pattern.compile("^\\h+");
    private static final Pattern INCOMPLETE_TAIL = Pattern.compile("\\h*" + HAN + "{0,6}…");

    interface Measure {
        float width(String text);
    }

    private final List<List<String>> lines;

    private PoemWidgetVerse(List<List<String>> lines) {
        this.lines = lines;
    }

    static PoemWidgetVerse parse(String excerpt) {
        String[] sourceLines = excerpt.split("\\r\\n|[\\r\\n\\u0085\\u2028\\u2029]", -1);
        List<List<String>> lines = new ArrayList<>();
        boolean hasVerse = false;
        for (int i = 0; i < sourceLines.length; i++) {
            String line = sourceLines[i];
            List<String> clauses = new ArrayList<>();
            Matcher matcher = CLAUSE.matcher(line);
            int consumed = 0;
            while (matcher.find()) {
                if (matcher.start() != consumed) return null;
                clauses.add(matcher.group());
                consumed = matcher.end();
            }
            String tail = line.substring(consumed);
            boolean incompleteTail = i == sourceLines.length - 1 && (hasVerse || !clauses.isEmpty())
                && INCOMPLETE_TAIL.matcher(tail).matches();
            if (!WHITESPACE.matcher(tail).matches() && !incompleteTail) return null;
            if (!clauses.isEmpty()) hasVerse = true;
            if (!incompleteTail || !clauses.isEmpty()) lines.add(clauses);
        }
        return hasVerse ? new PoemWidgetVerse(lines) : null;
    }

    List<String> rows(float width, Measure measure, int maxLines) {
        List<String> rows = new ArrayList<>();
        for (List<String> line : lines) {
            String row = "";
            for (String clause : line) {
                String combined = row + clause;
                if (!row.isEmpty() && measure.width(combined) > width) {
                    rows.add(row);
                    if (rows.size() == maxLines) return rows;
                    row = LEADING_SPACE.matcher(clause).replaceFirst("");
                } else {
                    row = combined;
                }
            }
            rows.add(row);
            if (rows.size() == maxLines) return rows;
        }
        return rows;
    }
}
