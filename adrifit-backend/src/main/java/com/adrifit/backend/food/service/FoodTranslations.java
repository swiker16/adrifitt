package com.adrifit.backend.food.service;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Spanish food names → USDA FoodData Central search terms (USDA only understands English). Only
 * names are translated: kcal and macros always come from the API. Each term was checked against
 * FoodData Central so its first result is the right food (raw, generic).
 *
 * <p>{@code unitGrams} is the edible weight of one unit, so quantities in "ud" / "cáps" can be
 * converted (USDA values are per 100 g).
 */
public final class FoodTranslations {

    public record Entry(String query, BigDecimal unitGrams) {
    }

    private static final Map<String, Entry> ENTRIES = new LinkedHashMap<>();

    static {
        // Carnes
        add("pechuga de pollo", "chicken breast boneless skinless raw");
        add("pollo", "chicken breast boneless skinless raw");
        add("muslo de pollo", "chicken thigh boneless skinless raw");
        add("contramuslo de pollo", "chicken thigh boneless skinless raw");
        add("pechuga de pavo", "turkey breast meat only raw");
        add("pavo", "turkey breast meat only raw");
        add("fiambre de pavo", "turkey breast low salt prepackaged or deli luncheon meat");
        add("carne roja", "beef ground 93% lean meat raw");
        add("carne picada", "beef ground 93% lean meat raw");
        add("ternera", "beef top sirloin steak raw");
        add("solomillo de ternera", "beef top sirloin steak raw");
        add("lomo de cerdo", "pork loin tenderloin raw");
        add("solomillo de cerdo", "pork loin tenderloin raw");
        add("jamon cocido", "ham sliced regular");
        add("jamon york", "ham sliced regular");
        add("jamon serrano", "pork cured ham extra lean");
        add("conejo", "rabbit");
        add("cordero", "lamb");
        // Pescados y marisco
        add("salmon", "salmon atlantic farmed raw");
        add("sardinas", "sardine atlantic canned in oil");
        add("sardina", "sardine atlantic canned in oil");
        add("trucha", "trout rainbow farmed raw");
        add("boquerones", "anchovy european raw");
        add("anchoas", "anchovy european raw");
        add("merluza", "fish whiting mixed species raw");
        add("bacalao", "cod atlantic raw");
        add("atun al natural", "tuna light canned in water drained");
        add("atun en lata", "tuna light canned in water drained");
        add("atun", "tuna fresh yellowfin raw");
        add("gambas", "shrimp raw");
        add("langostinos", "shrimp raw");
        add("lubina", "sea bass");
        add("dorada", "sea bass");
        add("calamar", "squid raw");
        add("sepia", "squid raw");
        add("mejillones", "mussels blue raw");
        // Huevos
        add("clara de huevo", "egg white raw fresh");
        add("claras de huevo", "egg white raw fresh");
        add("claras", "egg white raw fresh");
        add("huevo talla l", "egg whole raw fresh", 58);
        add("huevo talla xl", "egg whole raw fresh", 65);
        add("huevo talla m", "egg whole raw fresh", 50);
        add("huevo", "egg whole raw fresh", 55);
        add("huevos", "egg whole raw fresh", 55);
        // Lácteos
        add("leche entera", "milk whole 3.25%");
        add("leche semidesnatada", "milk reduced fat 2%");
        add("leche desnatada", "milk nonfat fluid");
        add("leche", "milk reduced fat 2%");
        add("kefir", "kefir");
        add("yogur griego 0", "yogurt greek plain nonfat", 125);
        add("yogur griego", "yogurt plain whole milk", 125);
        add("yogur natural", "yogurt plain whole milk", 125);
        add("yogur", "yogurt plain whole milk", 125);
        add("skyr", "yogurt greek plain nonfat", 150);
        add("queso fresco batido", "cheese cottage nonfat uncreamed dry");
        add("queso cottage", "cheese cottage lowfat");
        add("requeson", "cheese ricotta part skim milk");
        add("queso fresco", "cheese fresh queso fresco");
        add("queso havarti light", "cheese muenster low fat");
        add("queso light", "cheese muenster low fat");
        add("queso curado", "cheese parmesan hard");
        add("queso parmesano", "cheese parmesan hard");
        add("queso cheddar", "cheese cheddar");
        add("mozzarella", "cheese mozzarella whole milk");
        // Cereales y tubérculos
        add("arroz basmati", "rice white long-grain regular raw unenriched");
        add("arroz blanco", "rice white long-grain regular raw unenriched");
        add("arroz integral", "rice brown long-grain raw");
        add("arroz", "rice white long-grain regular raw unenriched");
        add("crema de arroz", "rice flour white");
        add("harina de arroz", "rice flour white");
        add("copos de avena", "cereals oats regular and quick not fortified dry");
        add("harina de avena", "cereals oats regular and quick not fortified dry");
        add("avena", "cereals oats regular and quick not fortified dry");
        add("pasta integral", "pasta dry unenriched");
        add("pasta", "pasta dry unenriched");
        add("macarrones", "pasta dry unenriched");
        add("espaguetis", "pasta dry unenriched");
        add("quinoa", "quinoa uncooked");
        add("cuscus", "couscous dry");
        add("pan integral", "bread whole-wheat commercially prepared");
        add("pan de centeno", "bread rye");
        add("pan de molde", "bread white commercially prepared", 25);
        add("pan blanco", "bread white commercially prepared");
        add("pan", "bread white commercially prepared");
        add("tortitas de arroz", "rice cakes brown rice plain", 8);
        add("cereales de maiz", "cereals ready-to-eat corn flakes");
        add("corn flakes", "cereals ready-to-eat corn flakes");
        add("harina de trigo", "flour wheat all-purpose");
        add("patata", "potatoes flesh and skin raw");
        add("patatas", "potatoes flesh and skin raw");
        add("boniato", "sweet potato raw unprepared includes foods");
        add("batata", "sweet potato raw unprepared includes foods");
        // Legumbres
        add("lentejas", "lentils raw");
        add("garbanzos", "chickpeas mature seeds raw");
        add("alubias", "beans kidney red mature seeds raw");
        add("judias blancas", "beans kidney red mature seeds raw");
        add("edamame", "edamame frozen unprepared");
        add("tofu", "tofu raw firm");
        add("hummus", "hummus commercial");
        // Frutas
        add("platano", "bananas raw", 120);
        add("banana", "bananas raw", 120);
        add("manzana", "apples raw with skin", 170);
        add("pera", "pears raw", 160);
        add("naranja", "oranges raw all commercial varieties", 160);
        add("mandarina", "tangerines mandarin oranges raw", 70);
        add("kiwi", "kiwifruit green raw", 75);
        add("fresas", "strawberries raw");
        add("arandanos", "blueberries raw");
        add("pina", "pineapple raw all varieties");
        add("mango", "mangos raw");
        add("uva", "grapes red or green raw");
        add("uvas", "grapes red or green raw");
        add("sandia", "watermelon raw");
        add("melon", "melons cantaloupe raw");
        add("melocoton", "peaches yellow raw", 150);
        add("datiles", "dates medjool", 24);
        add("pieza de fruta", "apples raw with skin", 150);
        add("fruta", "apples raw with skin", 150);
        // Verduras
        add("vegetales", "vegetables mixed frozen unprepared");
        add("verduras", "vegetables mixed frozen unprepared");
        add("brocoli", "broccoli raw");
        add("espinacas", "spinach raw");
        add("lechuga", "lettuce green leaf raw");
        add("tomate", "tomatoes red ripe raw");
        add("pepino", "cucumber with peel raw");
        add("calabacin", "zucchini summer squash raw");
        add("pimiento", "peppers sweet red raw");
        add("cebolla", "onions raw");
        add("zanahoria", "carrots raw");
        add("champinones", "mushrooms white raw");
        add("esparragos", "asparagus raw");
        add("judias verdes", "beans snap green raw");
        add("coliflor", "cauliflower raw");
        add("berenjena", "eggplant raw");
        // Grasas y frutos secos
        add("aove", "oil olive salad or cooking");
        add("aceite de oliva", "oil olive salad or cooking");
        add("aceite de coco", "coconut oil");
        add("mantequilla", "butter salted");
        add("aguacate", "avocados raw all commercial varieties");
        add("aceitunas", "olives ripe canned");
        add("frutos secos", "nuts mixed nuts dry roasted");
        add("nueces", "walnuts english");
        add("almendras", "nuts almonds");
        add("anacardos", "cashew nuts raw");
        add("pistachos", "pistachio nuts raw");
        add("avellanas", "hazelnuts");
        add("crema de cacahuete", "peanut butter smooth style without salt");
        add("mantequilla de cacahuete", "peanut butter smooth style without salt");
        add("semillas de chia", "chia seeds dried");
        add("chocolate negro", "chocolate dark 70-85% cacao solids");
        // Suplementos
        add("proteina whey", "whey protein powder");
        add("whey", "whey protein powder");
        add("omega 3", "fish oil salmon", 1);
        // Otros
        add("bebida vegetal", "soymilk unsweetened");
        add("bebida de soja", "soymilk unsweetened");
        add("bebida de almendra", "almond milk unsweetened");
        add("miel", "honey");
        add("azucar", "sugars granulated");
        add("mermelada", "jam preserves");
        add("cacao puro", "cocoa dry powder unsweetened");
        add("cacao en polvo", "cocoa dry powder unsweetened");
    }

    /** Keys longest first, so "clara de huevo" wins over "huevo". */
    private static final List<String> KEYS = ENTRIES.keySet().stream()
            .sorted(Comparator.comparingInt(String::length).reversed()).toList();

    private FoodTranslations() {
    }

    private static void add(String spanish, String query) {
        ENTRIES.put(normalize(spanish), new Entry(query, null));
    }

    private static void add(String spanish, String query, int unitGrams) {
        ENTRIES.put(normalize(spanish), new Entry(query, BigDecimal.valueOf(unitGrams)));
    }

    /** The translation for a diet food name: exact, or the longest known name it contains. */
    public static Optional<Entry> find(String foodName) {
        String n = normalize(foodName);
        if (n.isEmpty()) {
            return Optional.empty();
        }
        Entry exact = ENTRIES.get(n);
        if (exact != null) {
            return Optional.of(exact);
        }
        String padded = " " + n + " ";
        return KEYS.stream().filter(k -> padded.contains(" " + k + " ")).findFirst().map(ENTRIES::get);
    }

    /** Lower case, no accents, only letters/digits separated by single spaces. */
    public static String normalize(String s) {
        if (s == null) {
            return "";
        }
        String n = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
        return n.replaceAll("[^a-z0-9]+", " ").trim();
    }
}
