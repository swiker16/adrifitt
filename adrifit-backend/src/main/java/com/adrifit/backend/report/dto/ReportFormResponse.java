package com.adrifit.backend.report.dto;

import com.adrifit.backend.measure.BodyMeasures;
import java.util.List;

/** What the client's check-in asks for: body measurements only in plans that include them. */
public record ReportFormResponse(boolean measurementsRequired, String instructions, List<BodyMeasures.Measure> measurements) {
}
