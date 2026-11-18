package com.adrifit.backend.workout.dto;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * The fields each series type needs ("Rest-pause" needs its mini-series, "Drop set" the % of
 * reduction…). Each missing field is reported on that field with a message in Spanish.
 */
@Documented
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = ValidExerciseBlock.Validator.class)
public @interface ValidExerciseBlock {

    String message() default "Revisa los datos del bloque";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<ValidExerciseBlock, ExerciseBlock> {

        @Override
        public boolean isValid(ExerciseBlock b, ConstraintValidatorContext ctx) {
            if (b == null || b.type() == null) {
                return true; // @NotNull on the type reports it
            }
            ctx.disableDefaultConstraintViolation();
            String type = b.type().label();
            boolean ok = true;
            switch (b.type()) {
                case WARMUP, NORMAL, TOP_SET, BACK_OFF, DROP_SET, SUPERSET, CLUSTER, ISOMETRIC ->
                        ok &= require(ctx, b.sets() != null, "sets", type + ": indica el número de series");
                default -> {
                }
            }
            switch (b.type()) {
                case TOP_SET, BACK_OFF -> ok &= require(ctx, !blank(b.reps()), "reps", type + ": indica las repeticiones");
                case REST_PAUSE -> ok &= require(ctx, b.miniSets() != null && b.miniSets().size() >= 2, "miniSets",
                        "Rest-pause: indica al menos dos mini-series (p. ej. 5 + 5 + 5)");
                case DROP_SET -> ok &= require(ctx, b.dropPercent() != null, "dropPercent",
                        "Drop set: indica el % de reducción del peso");
                case MYO_REPS -> ok &= require(ctx, !blank(b.activationReps()), "activationReps",
                        "Myo-reps: indica las repeticiones de activación");
                case CLUSTER -> {
                    ok &= require(ctx, b.miniSetCount() != null, "miniSetCount", "Cluster: indica las mini-series por serie");
                    ok &= require(ctx, !blank(b.miniReps()), "miniReps", "Cluster: indica las repeticiones por mini-serie");
                }
                case SUPERSET -> ok &= require(ctx, !blank(b.partnerExercise()), "partnerExercise",
                        "Superset: indica el ejercicio B");
                case ISOMETRIC -> ok &= require(ctx, b.holdSeconds() != null, "holdSeconds",
                        "Isométrica: indica el tiempo de contracción");
                case AMRAP -> ok &= require(ctx, b.durationSeconds() != null, "durationSeconds",
                        "AMRAP: indica el tiempo");
                case CHAINED -> ok &= require(ctx, b.segments() != null && b.segments().size() >= 2, "segments",
                        "Series encadenadas: añade al menos dos tramos");
                case OTHER -> ok &= require(ctx, !blank(b.title()) || (b.fields() != null && !b.fields().isEmpty()), "fields",
                        "Otro: pon un título o añade al menos un campo");
                default -> {
                }
            }
            return ok;
        }

        private static boolean require(ConstraintValidatorContext ctx, boolean present, String field, String message) {
            if (!present) {
                ctx.buildConstraintViolationWithTemplate(message).addPropertyNode(field).addConstraintViolation();
            }
            return present;
        }

        private static boolean blank(String s) {
            return s == null || s.isBlank();
        }
    }
}
