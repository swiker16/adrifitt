package com.adrifit.backend.lead.dto;

import java.util.List;

/**
 * An answered questionnaire ready to be shown to the trainer (request and client file): the
 * template's sections with their questions as labels, only the ones answered.
 */
public record QuestionnaireView(
        String template,
        String title,
        /** Something to look at closely: injuries, pathologies, hormonal alterations… */
        boolean healthFlag,
        List<Item> personal,
        List<Section> sections,
        List<Item> measurements,
        List<Photo> photos,
        Long planId,
        String planName,
        /** MONTHLY | QUARTERLY | SEMIANNUAL | ANNUAL */
        String billingPeriod
) {
    public record Item(String label, String value, boolean health) {
    }

    public record Section(String title, List<Item> items) {
    }

    /** {@code url} is served to the trainer only. */
    public record Photo(Long id, String url) {
    }
}
