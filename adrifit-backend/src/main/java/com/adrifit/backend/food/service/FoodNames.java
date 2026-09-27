package com.adrifit.backend.food.service;

import java.text.Normalizer;
import java.util.Locale;

public final class FoodNames {

    private FoodNames() {
    }

    /** Lower case, no accents, single spaces: "Plátano  " and "platano" are the same food. */
    public static String normalize(String name) {
        if (name == null) {
            return "";
        }
        String n = Normalizer.normalize(name, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    }
}
