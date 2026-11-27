package com.adrifit.backend.clientimport;

import static com.adrifit.backend.clientimport.ImportColumns.*;

import com.adrifit.backend.clientimport.ImportColumns.Column;
import com.adrifit.backend.clientimport.ImportColumns.SheetDef;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.ClientAnchor;
import org.apache.poi.ss.usermodel.Comment;
import org.apache.poi.ss.usermodel.DataValidation;
import org.apache.poi.ss.usermodel.DataValidationHelper;
import org.apache.poi.ss.usermodel.Drawing;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/**
 * The Excel the trainer downloads to fill in: an instructions sheet, one sheet per kind of data with
 * an example in grey (skipped on import), drop-downs for the fixed values (plan, sex, series type…)
 * and the format hint of each column in its title.
 */
final class ImportTemplate {

    private static final int DATA_ROWS = 1000;
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private ImportTemplate() {
    }

    static byte[] build(List<String> planNames, List<String> questionnaireNames, LocalDate today) throws IOException {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Styles st = new Styles(wb);
            instructions(wb, st, planNames, questionnaireNames);
            Sheet lists = wb.createSheet("Listas");
            Map<String, String> ranges = lists(lists, planNames, questionnaireNames);

            String plan = planNames.isEmpty() ? "Tu plan" : planNames.get(0);
            String nextMonth = today.plusMonths(1).withDayOfMonth(1).format(DATE);
            sheet(wb, st, CLIENTS, List.of(
                    List.of("laura.garcia@ejemplo.com", "Laura", "García López", "600 123 456", "14/05/1992", "Mujer",
                            "Perder grasa y ganar fuerza", plan, "Mensual", "", "", nextMonth, "EJEMPLO-R1", "EJEMPLO-D1", "",
                            "60", "Molestias en la rodilla izquierda", "")),
                    Map.of(C_SEX, ranges.get("sexo"), C_PLAN, ranges.get("planes"), C_PERIOD, ranges.get("modalidad"),
                            C_QUESTIONNAIRE, ranges.get("cuestionarios")));
            sheet(wb, st, ROUTINES, List.of(
                    routine("1", "Torso", "Press banca", "Pecho", "Aproximaciones", "2", "12", "", "60", ""),
                    routine("1", "Torso", "Press banca", "Pecho", "Lineal", "3", "8-10", "2", "120", ""),
                    routine("1", "Torso", "Remo con barra", "Espalda", "", "3", "10", "2", "90", ""),
                    routine("1", "Torso", "Press militar", "Hombro", "Rest-pause", "1", "", "1", "120", "8+4+3"),
                    routine("2", "Pierna", "Sentadilla", "Cuádriceps", "Lineal", "4", "6-8", "2", "150", ""),
                    routine("2", "Pierna", "Prensa", "Cuádriceps", "Drop set", "2", "12", "0", "120", "20"),
                    routine("2", "Pierna", "Curl femoral", "Isquios", "Superserie", "3", "12", "", "90", "Elevación de talones"),
                    routine("2", "Pierna", "Plancha", "Core", "Isométrica", "3", "", "", "60", "45")),
                    Map.of(R_LEVEL, ranges.get("nivel"), R_TYPE, ranges.get("tipo")));
            sheet(wb, st, DIETS, List.of(
                    diet("Desayuno", "08:00", "Copos de avena", "60", "g", "", "", "", "", ""),
                    diet("Desayuno", "08:00", "Leche semidesnatada", "250", "ml", "", "", "", "", ""),
                    diet("Desayuno", "08:00", "Plátano", "1", "ud", "120", "", "", "", "", ""),
                    diet("Comida", "14:00", "Pechuga de pollo", "150", "g", "165", "35", "0", "2", ""),
                    diet("Comida", "14:00", "Arroz blanco", "70", "g", "", "", "", "", ""),
                    diet("Comida", "14:00", "Patata cocida", "300", "g", "", "", "", "", "Sí"),
                    diet("Comida", "14:00", "Aceite de oliva virgen extra", "10", "ml", "", "", "", "", ""),
                    diet("Cena", "21:00", "Merluza", "200", "g", "", "", "", "", ""),
                    diet("Cena", "21:00", "Verduras al vapor", "250", "g", "", "", "", "", "")),
                    Map.of(D_ALTERNATIVE, ranges.get("si")));
            sheet(wb, st, SUPPLEMENTS, List.of(
                    List.of("laura.garcia@ejemplo.com", "Creatina monohidrato", "5 g", "Con el desayuno", "08:00", ""),
                    List.of("laura.garcia@ejemplo.com", "Proteína whey", "30 g", "Después de entrenar", "", "Con agua o leche")),
                    Map.of());
            sheet(wb, st, QUESTIONNAIRES, List.of(
                    List.of("laura.garcia@ejemplo.com", "Salud", "¿Tienes alguna lesión o patología?", "Condromalacia rotuliana en la rodilla izquierda"),
                    List.of("laura.garcia@ejemplo.com", "Salud", "¿Tomas alguna medicación?", "No"),
                    List.of("laura.garcia@ejemplo.com", "Hábitos", "¿Cuántas horas duermes?", "7"),
                    List.of("laura.garcia@ejemplo.com", "Entrenamiento", "¿Cuántos días puedes entrenar?", "4 días, por la tarde")),
                    Map.of());

            wb.setSheetHidden(wb.getSheetIndex(lists), true);
            wb.setActiveSheet(0);
            wb.write(out);
            return out.toByteArray();
        }
    }

    private static List<String> routine(String day, String dayName, String exercise, String muscle, String type, String sets,
                                        String reps, String rir, String rest, String detail) {
        boolean first = day.equals("1") && exercise.equals("Press banca") && type.equals("Aproximaciones");
        return List.of("EJEMPLO-R1", first ? "Torso / Pierna" : "", first ? "Rutina de 2 días" : "", first ? "Intermedio" : "",
                first ? "8" : "", day, dayName, exercise, muscle, type, sets, reps, rir, rest, detail, "");
    }

    private static List<String> diet(String meal, String time, String food, String qty, String unit, String kcal,
                                     String protein, String carbs, String fat, String alternative) {
        return diet(meal, time, food, qty, unit, "", kcal, protein, carbs, fat, alternative);
    }

    private static List<String> diet(String meal, String time, String food, String qty, String unit, String unitGrams, String kcal,
                                     String protein, String carbs, String fat, String alternative) {
        boolean first = food.equals("Copos de avena");
        return List.of("EJEMPLO-D1", first ? "Definición 1800 kcal" : "", first ? "Perder grasa" : "", "", meal, time, food,
                qty, unit, unitGrams, kcal, protein, carbs, fat, "", "", alternative, "");
    }

    private static void instructions(XSSFWorkbook wb, Styles st, List<String> plans, List<String> questionnaires) {
        Sheet s = wb.createSheet("Instrucciones");
        s.setColumnWidth(0, 26 * 256);
        s.setColumnWidth(1, 110 * 256);
        // Printed (or as PDF) on one page wide, so the sentences aren't split across pages.
        s.setFitToPage(true);
        s.getPrintSetup().setFitWidth((short) 1);
        s.getPrintSetup().setFitHeight((short) 0);
        s.getPrintSetup().setLandscape(true);
        int r = 0;
        r = line(s, r, st.title, "Importar clientes a AdriFitt", null);
        r = line(s, r, null, "Rellena las hojas y súbelas en Clientes › Importar. Antes de crear nada verás una vista previa con todo "
                + "lo que se va a importar y los errores que haya, fila por fila.", null);
        r++;
        r = line(s, r, st.bold, "Cómo funciona", null);
        r = line(s, r, null, "1. Rellena la hoja Clientes: una fila por cliente. Las columnas con * son obligatorias.", null);
        r = line(s, r, null, "2. Si quieres pasar también sus rutinas y dietas, rellena Rutinas y Dietas y pon su código en la "
                + "fila del cliente (columnas Rutina y Dieta). Una misma rutina o dieta puede ser de varios clientes.", null);
        r = line(s, r, null, "3. Suplementos y Cuestionarios son opcionales: una fila por suplemento o por pregunta, con el email del cliente.", null);
        r = line(s, r, null, "4. Sube el archivo, revisa la vista previa y pulsa Importar. Los clientes se crean SIN enviarles ningún correo.", null);
        r = line(s, r, null, "5. Cuando lo hayas revisado todo en la app, pulsa Enviar: cada cliente recibe un correo para activar "
                + "su cuenta y elegir su contraseña.", null);
        r++;
        r = line(s, r, st.bold, "A tener en cuenta", null);
        r = line(s, r, null, "• Las filas en gris son un ejemplo y no se importan (emails @ejemplo.com y códigos que empiezan por EJEMPLO). Puedes borrarlas.", null);
        r = line(s, r, null, "• Al importar no se genera ningún cobro: el primero será en la fecha de «Próximo cobro» (vacío = dentro de un periodo).", null);
        r = line(s, r, null, "• Si un email ya está en la app, esa fila se salta: no se duplica ni se modifica el cliente.", null);
        r = line(s, r, null, "• Las fechas, como 14/05/1992. Los decimales, con coma o punto.", null);
        r = line(s, r, null, "• Si en Dietas dejas vacíos kcal y macros, la app los calcula con su base de alimentos.", null);
        r++;
        r = line(s, r, st.bold, "Tus planes", String.join(", ", plans.isEmpty() ? List.of("(aún no tienes ninguno: créalo en Planes)") : plans));
        r = line(s, r, st.bold, "Tus cuestionarios", String.join(", ", questionnaires));
        r++;
        for (SheetDef def : SHEETS) {
            r = line(s, r, st.bold, "Hoja " + def.name(), def.help());
            for (Column c : def.columns()) {
                String help = (c.help() != null ? c.help() : "") + (c.hint() != null ? (c.help() != null ? " " : "") + "Formato: " + c.hint() + "." : "");
                r = line(s, r, null, "   " + c.header() + (c.required() ? " *" : ""), help.isBlank() ? null : help);
            }
            r++;
        }
    }

    private static int line(Sheet s, int r, CellStyle style, String a, String b) {
        Row row = s.createRow(r);
        Cell ca = row.createCell(0);
        ca.setCellValue(a);
        if (style != null) ca.setCellStyle(style);
        if (b != null) {
            row.createCell(1).setCellValue(b);
        } else if (a.length() > 26) {
            // A sentence across both columns (it would be cut where column A ends in some viewers).
            s.addMergedRegion(new org.apache.poi.ss.util.CellRangeAddress(r, r, 0, 1));
        }
        return r + 1;
    }

    /** Values of the drop-downs, on a hidden sheet; returns each list's range. */
    private static Map<String, String> lists(Sheet s, List<String> plans, List<String> questionnaires) {
        Map<String, List<String>> values = new LinkedHashMap<>();
        values.put("sexo", List.of("Mujer", "Hombre", "Otro"));
        values.put("planes", plans.isEmpty() ? List.of("") : plans);
        values.put("modalidad", List.of("Mensual", "Trimestral", "Semestral", "Anual"));
        values.put("cuestionarios", questionnaires.isEmpty() ? List.of("") : questionnaires);
        values.put("nivel", List.of("Principiante", "Intermedio", "Avanzado"));
        values.put("tipo", List.of("Lineal", "Aproximaciones", "Top Set", "Back Off", "Rest-pause", "Drop set", "Superserie", "Isométrica", "AMRAP", "Otro"));
        values.put("si", List.of("Sí"));
        Map<String, String> ranges = new LinkedHashMap<>();
        int col = 0;
        for (var e : values.entrySet()) {
            List<String> list = e.getValue();
            for (int i = 0; i < list.size(); i++) {
                Row row = s.getRow(i) != null ? s.getRow(i) : s.createRow(i);
                row.createCell(col).setCellValue(list.get(i));
            }
            String letter = org.apache.poi.ss.util.CellReference.convertNumToColString(col);
            ranges.put(e.getKey(), "Listas!$" + letter + "$1:$" + letter + "$" + list.size());
            col++;
        }
        return ranges;
    }

    private static void sheet(XSSFWorkbook wb, Styles st, SheetDef def, List<List<String>> examples, Map<Column, String> dropDowns) {
        Sheet s = wb.createSheet(def.name());
        Drawing<?> drawing = s.createDrawingPatriarch();
        Row header = s.createRow(0);
        header.setHeightInPoints(30);
        List<Column> cols = def.columns();
        for (int i = 0; i < cols.size(); i++) {
            Column c = cols.get(i);
            Cell cell = header.createCell(i);
            cell.setCellValue(c.title());
            cell.setCellStyle(c.required() ? st.headerRequired : st.header);
            s.setColumnWidth(i, Math.max(c.width(), Math.min(c.title().length() + 2, 40)) * 256);
            String help = c.help() != null ? c.help() : c.hint();
            if (help != null) {
                ClientAnchor anchor = wb.getCreationHelper().createClientAnchor();
                anchor.setCol1(i);
                anchor.setCol2(i + 4);
                anchor.setRow1(0);
                anchor.setRow2(4);
                Comment comment = drawing.createCellComment(anchor);
                comment.setString(wb.getCreationHelper().createRichTextString(help));
                comment.setAuthor("AdriFitt");
                cell.setCellComment(comment);
            }
        }
        for (int r = 0; r < examples.size(); r++) {
            Row row = s.createRow(r + 1);
            List<String> values = examples.get(r);
            for (int i = 0; i < values.size() && i < cols.size(); i++) {
                Cell cell = row.createCell(i);
                cell.setCellValue(values.get(i));
                cell.setCellStyle(st.example);
            }
        }
        // Everything as text: Excel would otherwise turn "8-10" into a date or drop the 0 of a phone.
        for (int i = 0; i < cols.size(); i++) {
            s.setDefaultColumnStyle(i, st.text);
        }
        s.createFreezePane(0, 1);
        DataValidationHelper helper = s.getDataValidationHelper();
        for (var e : dropDowns.entrySet()) {
            int i = cols.indexOf(e.getKey());
            if (i < 0 || e.getValue() == null) continue;
            DataValidation v = helper.createValidation(helper.createFormulaListConstraint(e.getValue()),
                    new CellRangeAddressList(1, DATA_ROWS, i, i));
            // Only a suggestion: a value typed by hand is checked on import with a clear message.
            v.setShowErrorBox(false);
            v.setSuppressDropDownArrow(true);
            s.addValidationData(v);
        }
    }

    private static final class Styles {
        final CellStyle title;
        final CellStyle bold;
        final CellStyle header;
        final CellStyle headerRequired;
        final CellStyle example;
        final CellStyle text;

        Styles(XSSFWorkbook wb) {
            Font big = wb.createFont();
            big.setBold(true);
            big.setFontHeightInPoints((short) 16);
            title = wb.createCellStyle();
            title.setFont(big);

            Font b = wb.createFont();
            b.setBold(true);
            bold = wb.createCellStyle();
            bold.setFont(b);

            text = wb.createCellStyle();
            text.setDataFormat(wb.createDataFormat().getFormat("@"));

            Font white = wb.createFont();
            white.setBold(true);
            white.setColor(IndexedColors.WHITE.getIndex());
            header = headerStyle(wb, white, IndexedColors.GREY_50_PERCENT);
            headerRequired = headerStyle(wb, white, IndexedColors.DARK_TEAL);

            Font grey = wb.createFont();
            grey.setItalic(true);
            grey.setColor(IndexedColors.GREY_50_PERCENT.getIndex());
            example = wb.createCellStyle();
            example.setFont(grey);
            example.setDataFormat(wb.createDataFormat().getFormat("@"));
        }

        private static CellStyle headerStyle(XSSFWorkbook wb, Font font, IndexedColors fill) {
            CellStyle s = wb.createCellStyle();
            s.setFont(font);
            s.setFillForegroundColor(fill.getIndex());
            s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            s.setWrapText(true);
            s.setBorderBottom(BorderStyle.THIN);
            s.setVerticalAlignment(org.apache.poi.ss.usermodel.VerticalAlignment.CENTER);
            return s;
        }
    }
}
