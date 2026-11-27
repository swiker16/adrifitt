package com.adrifit.backend.clientimport;

import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Requests and responses of the client import (Clientes › Importar). */
public final class ImportDtos {

    private ImportDtos() {
    }

    /**
     * A problem found in the file. {@code row} is the row number as Excel shows it; sheet, row and
     * column are null when the problem is about the whole file. Errors block the import, warnings don't.
     */
    public record Issue(String sheet, Integer row, String column, String message, boolean warning) {

        static Issue error(String sheet, Integer row, String column, String message) {
            return new Issue(sheet, row, column, message, false);
        }

        static Issue warning(String sheet, Integer row, String column, String message) {
            return new Issue(sheet, row, column, message, true);
        }
    }

    // ── Preview ─────────────────────────────────────────────────────────────

    /**
     * What the import would create, as the trainer reviews it before accepting. Nothing is saved yet.
     * {@code canImport} = no errors and something to import.
     */
    public record Preview(boolean canImport, List<Issue> errors, List<Issue> warnings, Totals totals,
                          List<ClientPreview> clients, List<RoutinePreview> routines, List<DietPreview> diets) {
    }

    public record Totals(int clients, int skippedClients, int routines, int diets, int supplements, int questionnaires) {
    }

    /**
     * @param skipped already in the app (same email): the row is left out
     */
    public record ClientPreview(int row, String name, String email, String phone, LocalDate birthDate, String sex,
                                String objective, String plan, String billing, String price, LocalDate firstCharge,
                                String routine, String diet, LocalDate dietStart, BigDecimal targetWeightKg, String notes,
                                String questionnaireToSend, List<SupplementPreview> supplements, List<AnswerPreview> answers,
                                boolean skipped) {
    }

    public record SupplementPreview(String name, String dose, String timing, String time) {
    }

    public record AnswerPreview(String section, String question, String answer) {
    }

    public record RoutinePreview(String code, String name, String level, Integer weeks, int exercises,
                                 List<RoutineDayPreview> days, List<String> clients) {
    }

    public record RoutineDayPreview(int day, String name, List<ExercisePreview> exercises) {
    }

    public record ExercisePreview(String name, String muscleGroup, List<String> sets, String notes) {
    }

    public record DietPreview(String code, String name, String objective, int foods, List<DietDayPreview> days,
                              List<String> clients) {
    }

    public record DietDayPreview(String name, Integer kcal, List<MealPreview> meals) {
    }

    public record MealPreview(String name, String time, List<FoodPreview> foods) {
    }

    /** {@code kcal} null = the app will calculate it. */
    public record FoodPreview(String name, String quantity, Integer kcal, List<String> alternatives) {
    }

    // ── Result ──────────────────────────────────────────────────────────────

    public record Result(int clients, int routines, int diets, int supplements, int questionnaires, int invitesPending,
                         List<String> macrosNotFound) {
    }

    // ── Invitations ─────────────────────────────────────────────────────────

    /**
     * An imported client and where his activation is: PENDING (not sent), SENT (link waiting),
     * EXPIRED (link out of date) or ACTIVE (account activated).
     */
    public record Invite(Long clientId, String name, String email, String plan, String status, Instant importedAt,
                         Instant expiresAt, String questionnaire) {
    }

    public record Invites(int pending, List<Invite> clients) {
    }

    /**
     * Sends the activation link. {@code clientIds} empty = every imported client not invited yet;
     * a client already invited whose link is still waiting or expired gets a new one when named.
     */
    public record SendRequest(List<Long> clientIds,
                              @Size(max = 1000, message = "El mensaje admite 1000 caracteres como máximo") String message) {
    }

    public record SendResult(int sent, List<String> failed) {
    }
}
