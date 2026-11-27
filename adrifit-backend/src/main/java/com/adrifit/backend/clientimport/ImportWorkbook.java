package com.adrifit.backend.clientimport;

import com.adrifit.backend.clientimport.ImportColumns.Column;
import com.adrifit.backend.clientimport.ImportColumns.SheetDef;
import com.adrifit.backend.clientimport.ImportDtos.Issue;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

/**
 * Reads the uploaded template: every sheet becomes a list of {@link Line}s (one per non-empty row)
 * whose cells are looked up by column, with typed getters that record a problem in the trainer's words
 * ("Clientes, fila 4, Fecha de nacimiento: …") instead of failing.
 */
final class ImportWorkbook {

    static final int MAX_ROWS = 5000;

    private final Map<String, List<Line>> sheets = new HashMap<>();
    final List<Issue> issues = new ArrayList<>();

    private ImportWorkbook() {
    }

    static ImportWorkbook read(InputStream in) throws IOException {
        ImportWorkbook book = new ImportWorkbook();
        try (Workbook wb = WorkbookFactory.create(in)) {
            FormulaEvaluator evaluator = wb.getCreationHelper().createFormulaEvaluator();
            DataFormatter formatter = new DataFormatter(new java.util.Locale("es", "ES"));
            boolean any = false;
            for (SheetDef def : ImportColumns.SHEETS) {
                Sheet sheet = findSheet(wb, def.name());
                if (sheet == null) {
                    book.sheets.put(def.name(), List.of());
                    continue;
                }
                any = true;
                book.sheets.put(def.name(), book.readSheet(def, sheet, evaluator, formatter));
            }
            if (!any) {
                book.issues.add(Issue.error(null, null, null,
                        "El archivo no tiene ninguna de las hojas de la plantilla (Clientes, Rutinas, Dietas…). Descarga la plantilla y rellénala."));
            }
        } catch (RuntimeException e) {
            // Corrupt or not a spreadsheet at all (POI throws a variety of runtime exceptions).
            throw new IOException(e);
        }
        return book;
    }

    List<Line> lines(SheetDef def) {
        return sheets.getOrDefault(def.name(), List.of());
    }

    private static Sheet findSheet(Workbook wb, String name) {
        for (int i = 0; i < wb.getNumberOfSheets(); i++) {
            if (ImportColumns.key(wb.getSheetName(i)).equals(ImportColumns.key(name))) {
                return wb.getSheetAt(i);
            }
        }
        return null;
    }

    private List<Line> readSheet(SheetDef def, Sheet sheet, FormulaEvaluator evaluator, DataFormatter formatter) {
        // The header is the first row that names at least one known column (the template has it in row 1).
        Map<String, Integer> index = new HashMap<>();
        int headerRow = -1;
        for (int r = sheet.getFirstRowNum(); r <= Math.min(sheet.getLastRowNum(), sheet.getFirstRowNum() + 10) && headerRow < 0; r++) {
            Row row = sheet.getRow(r);
            if (row == null) continue;
            Map<String, Integer> found = new HashMap<>();
            for (Cell cell : row) {
                String key = ImportColumns.key(formatter.formatCellValue(cell));
                for (Column c : def.columns()) {
                    if (c.key().equals(key)) found.putIfAbsent(key, cell.getColumnIndex());
                }
            }
            if (!found.isEmpty()) {
                index = found;
                headerRow = r;
            }
        }
        if (headerRow < 0) {
            if (sheet.getPhysicalNumberOfRows() > 0) {
                issues.add(Issue.error(def.name(), null, null, "No se encuentra la fila de títulos de la plantilla: no se ha leído esta hoja."));
            }
            return List.of();
        }
        for (Column c : def.columns()) {
            if (c.required() && !index.containsKey(c.key())) {
                issues.add(Issue.error(def.name(), headerRow + 1, c.header(), "Falta la columna «" + c.header() + "»."));
            }
        }
        List<Line> lines = new ArrayList<>();
        for (int r = headerRow + 1; r <= sheet.getLastRowNum(); r++) {
            Row row = sheet.getRow(r);
            if (row == null) continue;
            Map<String, Cell> cells = new HashMap<>();
            boolean empty = true;
            for (var e : index.entrySet()) {
                Cell cell = row.getCell(e.getValue());
                if (cell != null) {
                    cells.put(e.getKey(), cell);
                    if (!formatter.formatCellValue(cell, evaluator).isBlank()) empty = false;
                }
            }
            if (empty) continue;
            if (lines.size() >= MAX_ROWS) {
                issues.add(Issue.error(def.name(), r + 1, null, "Como mucho " + MAX_ROWS + " filas por hoja: divide el archivo en varios."));
                break;
            }
            lines.add(new Line(def.name(), r + 1, cells, evaluator, formatter, issues));
        }
        return lines;
    }

    /** One row of a sheet. {@code row} is the row number as Excel shows it. */
    static final class Line {

        private static final Pattern NUMBER = Pattern.compile("^-?\\d+([.,]\\d+)?$");
        private static final List<DateTimeFormatter> DATES = List.of(
                DateTimeFormatter.ofPattern("d/M/uuuu"), DateTimeFormatter.ofPattern("d-M-uuuu"),
                DateTimeFormatter.ofPattern("d.M.uuuu"), DateTimeFormatter.ofPattern("uuuu-M-d"),
                DateTimeFormatter.ofPattern("d/M/uu"));

        final String sheet;
        final int row;
        private final Map<String, Cell> cells;
        private final FormulaEvaluator evaluator;
        private final DataFormatter formatter;
        private final List<Issue> issues;

        Line(String sheet, int row, Map<String, Cell> cells, FormulaEvaluator evaluator, DataFormatter formatter, List<Issue> issues) {
            this.sheet = sheet;
            this.row = row;
            this.cells = cells;
            this.evaluator = evaluator;
            this.formatter = formatter;
            this.issues = issues;
        }

        void error(Column column, String message) {
            issues.add(Issue.error(sheet, row, column != null ? column.header() : null, message));
        }

        void warn(Column column, String message) {
            issues.add(Issue.warning(sheet, row, column != null ? column.header() : null, message));
        }

        /** Trimmed text, null when empty. */
        String text(Column c) {
            Cell cell = cells.get(c.key());
            if (cell == null) return null;
            String s;
            try {
                s = formatter.formatCellValue(cell, evaluator);
            } catch (RuntimeException e) {
                s = null;
            }
            if (s == null) return null;
            s = s.replace(' ', ' ').trim();
            return s.isEmpty() ? null : s;
        }

        /** Text, with an error when it's longer than {@code max}. */
        String text(Column c, int max) {
            String s = text(c);
            if (s != null && s.length() > max) {
                error(c, "Admite " + max + " caracteres como máximo (tiene " + s.length() + ").");
                return s.substring(0, max);
            }
            return s;
        }

        /** Text that has to be there. */
        String required(Column c, int max, String missing) {
            String s = text(c, max);
            if (s == null) error(c, missing);
            return s;
        }

        BigDecimal decimal(Column c) {
            Cell cell = cells.get(c.key());
            if (cell == null) return null;
            CellType type = cell.getCellType() == CellType.FORMULA ? cell.getCachedFormulaResultType() : cell.getCellType();
            if (type == CellType.NUMERIC) {
                return BigDecimal.valueOf(cell.getNumericCellValue()).stripTrailingZeros();
            }
            String s = text(c);
            if (s == null) return null;
            s = s.replace("€", "").replace("kg", "").replace("cm", "").replace(" ", "");
            // 1.234,5 → 1234.5 ; 12,5 → 12.5
            if (s.contains(",") && s.contains(".")) s = s.replace(".", "");
            s = s.replace(',', '.');
            if (!NUMBER.matcher(s).matches()) {
                error(c, "«" + text(c) + "» no es un número.");
                return null;
            }
            return new BigDecimal(s).stripTrailingZeros();
        }

        Integer integer(Column c, int min, int max) {
            BigDecimal d = decimal(c);
            if (d == null) return null;
            if (d.scale() > 0 && d.stripTrailingZeros().scale() > 0) {
                error(c, "Tiene que ser un número entero.");
                return null;
            }
            int v = d.intValue();
            if (v < min || v > max) {
                error(c, "Va de " + min + " a " + max + ".");
                return null;
            }
            return v;
        }

        LocalDate date(Column c) {
            Cell cell = cells.get(c.key());
            if (cell == null) return null;
            CellType type = cell.getCellType() == CellType.FORMULA ? cell.getCachedFormulaResultType() : cell.getCellType();
            if (type == CellType.NUMERIC) {
                if (DateUtil.isCellDateFormatted(cell) || DateUtil.isValidExcelDate(cell.getNumericCellValue())) {
                    return cell.getLocalDateTimeCellValue().toLocalDate();
                }
            }
            String s = text(c);
            if (s == null) return null;
            for (DateTimeFormatter f : DATES) {
                try {
                    LocalDate d = LocalDate.parse(s, f);
                    // "5/3/90": two-digit years are read as 20xx; one in the future is a birth date of 19xx.
                    return f == DATES.get(DATES.size() - 1) && d.isAfter(LocalDate.now()) ? d.minusYears(100) : d;
                } catch (DateTimeParseException ignored) {
                    // next format
                }
            }
            error(c, "«" + s + "» no es una fecha (usa dd/mm/aaaa).");
            return null;
        }

        /** "08:00", "8:00", "8h", an Excel time… as "HH:mm"; null when empty or not a time. */
        String time(Column c) {
            Cell cell = cells.get(c.key());
            if (cell == null) return null;
            CellType type = cell.getCellType() == CellType.FORMULA ? cell.getCachedFormulaResultType() : cell.getCellType();
            if (type == CellType.NUMERIC && cell.getNumericCellValue() < 1 && cell.getNumericCellValue() >= 0) {
                int minutes = (int) Math.round(cell.getNumericCellValue() * 24 * 60);
                return String.format("%02d:%02d", (minutes / 60) % 24, minutes % 60);
            }
            String s = text(c);
            if (s == null) return null;
            Matcher m = Pattern.compile("^(\\d{1,2})(?:[:.h](\\d{2}))?\\s*h?$").matcher(s.toLowerCase());
            if (m.matches()) {
                int h = Integer.parseInt(m.group(1));
                int min = m.group(2) != null ? Integer.parseInt(m.group(2)) : 0;
                if (h < 24 && min < 60) return String.format("%02d:%02d", h, min);
            }
            return null;
        }

        /** Sí / Si / X / 1 / true. */
        boolean yes(Column c) {
            String s = text(c);
            if (s == null) return false;
            String k = ImportColumns.key(s);
            return k.equals("si") || k.equals("s") || k.equals("x") || k.equals("1") || k.equals("true") || k.equals("yes");
        }
    }
}
