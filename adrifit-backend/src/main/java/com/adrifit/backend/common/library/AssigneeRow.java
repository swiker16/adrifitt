package com.adrifit.backend.common.library;

/**
 * One active assignment of a template (routine or diet) with the client's name. The library loads all
 * of them in one query and groups them by template ({@link TemplateAssignees#byTemplate}).
 */
public record AssigneeRow(Long templateId, Long clientId, String firstName, String lastName) {}
