package com.adrifit.backend.video.service;

import java.text.Normalizer;
import java.util.Locale;

/**
 * Key that matches an exercise name to its demonstration video: lower case, without accents and with
 * single spaces ("Press  Banca " and "press banca" are the same exercise). Same rule as the app's
 * {@code exerciseKey} (shared/utils/exercise-key.ts).
 */
public final class ExerciseKeys {

    private ExerciseKeys() {
    }

    public static String of(String exerciseName) {
        if (exerciseName == null) {
            return "";
        }
        String noAccents = Normalizer.normalize(exerciseName, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        String key = noAccents.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
        return key.length() > 150 ? key.substring(0, 150) : key;
    }
}
