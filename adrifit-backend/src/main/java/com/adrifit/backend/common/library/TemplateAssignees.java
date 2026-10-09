package com.adrifit.backend.common.library;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Who has a template (routine or diet) active: the first {@value #SHOWN} (newest assignment first, the
 * avatars of the card) and how many in total.
 */
public record TemplateAssignees(List<AssignedClient> first, int count) {

    public static final int SHOWN = 3;
    public static final TemplateAssignees NONE = new TemplateAssignees(List.of(), 0);

    /** Groups the rows (newest assignment first) by template in one pass. */
    public static Map<Long, TemplateAssignees> byTemplate(List<AssigneeRow> rows) {
        Map<Long, List<AssignedClient>> shown = new HashMap<>();
        Map<Long, Integer> counts = new HashMap<>();
        for (AssigneeRow row : rows) {
            counts.merge(row.templateId(), 1, Integer::sum);
            List<AssignedClient> list = shown.computeIfAbsent(row.templateId(), k -> new ArrayList<>(SHOWN));
            if (list.size() < SHOWN) {
                list.add(AssignedClient.of(row));
            }
        }
        Map<Long, TemplateAssignees> result = new HashMap<>();
        counts.forEach((id, count) -> result.put(id, new TemplateAssignees(List.copyOf(shown.get(id)), count)));
        return result;
    }
}
