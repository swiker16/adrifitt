package com.adrifit.backend.common.exception;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import com.fasterxml.jackson.databind.exc.InvalidFormatException;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authorization.AuthorizationDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ApiError> handleNotFound(ResourceNotFoundException ex, HttpServletRequest request) {
        return build(HttpStatus.NOT_FOUND, ex.getMessage(), request, null);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiError> handleNoResource(NoResourceFoundException ex, HttpServletRequest request) {
        return build(HttpStatus.NOT_FOUND, "No se ha encontrado lo que buscas.", request, null);
    }

    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<ApiError> handleBusiness(BusinessException ex, HttpServletRequest request) {
        return build(HttpStatus.CONFLICT, ex.getMessage(), request, null);
    }

    @ExceptionHandler(PaymentFailedException.class)
    public ResponseEntity<ApiError> handlePaymentFailed(PaymentFailedException ex, HttpServletRequest request) {
        return build(HttpStatus.PAYMENT_REQUIRED, ex.getMessage(), request, null);
    }

    @ExceptionHandler(FeatureNotAvailableException.class)
    public ResponseEntity<ApiError> handleFeature(FeatureNotAvailableException ex, HttpServletRequest request) {
        return build(HttpStatus.FORBIDDEN, ex.getMessage(), request, null);
    }

    @ExceptionHandler(TooManyRequestsException.class)
    public ResponseEntity<ApiError> handleTooManyRequests(TooManyRequestsException ex, HttpServletRequest request) {
        return build(HttpStatus.TOO_MANY_REQUESTS, ex.getMessage(), request, null);
    }

    @ExceptionHandler(BadCredentialsException.class)
    public ResponseEntity<ApiError> handleBadCredentials(BadCredentialsException ex, HttpServletRequest request) {
        return build(HttpStatus.UNAUTHORIZED, "Usuario o contraseña incorrectos", request, null);
    }

    @ExceptionHandler({AccessDeniedException.class, AuthorizationDeniedException.class})
    public ResponseEntity<ApiError> handleAccessDenied(RuntimeException ex, HttpServletRequest request) {
        return build(HttpStatus.FORBIDDEN, "No tienes permiso para hacer esto.", request, null);
    }

    /**
     * Form validation: every field error readable on its own. Our own messages already say what to do
     * ("Indica tu altura"); the framework defaults don't say which field ("no debe estar vacío"), so
     * those get the field name in front ("Email: no debe estar vacío"). The first one is also the
     * message, for screens that show a single line.
     */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException ex, HttpServletRequest request) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        for (FieldError error : ex.getBindingResult().getFieldErrors()) {
            fieldErrors.putIfAbsent(error.getField(), readable(error.getField(), error.getDefaultMessage()));
        }
        ex.getBindingResult().getGlobalErrors().forEach(e -> fieldErrors.putIfAbsent(e.getObjectName(), e.getDefaultMessage()));
        String message = fieldErrors.isEmpty() ? "Revisa los datos del formulario." : fieldErrors.values().iterator().next();
        return build(HttpStatus.BAD_REQUEST, message, request, fieldErrors);
    }

    /** Unreadable body: say which field has the wrong format when we can tell. */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiError> handleUnreadable(HttpMessageNotReadableException ex, HttpServletRequest request) {
        String message = "Los datos enviados no son válidos. Revisa el formulario.";
        if (ex.getCause() instanceof MismatchedInputException mie && !mie.getPath().isEmpty()) {
            String field = mie.getPath().get(mie.getPath().size() - 1).getFieldName();
            if (field != null) {
                String kind = mie instanceof InvalidFormatException ife && ife.getTargetType() != null
                        && java.time.temporal.Temporal.class.isAssignableFrom(ife.getTargetType()) ? "la fecha" : "el valor";
                message = label(field) + ": " + kind + " no tiene un formato válido.";
            }
        }
        return build(HttpStatus.BAD_REQUEST, message, request, null);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiError> handleTypeMismatch(MethodArgumentTypeMismatchException ex, HttpServletRequest request) {
        return build(HttpStatus.BAD_REQUEST, label(ex.getName()) + ": el valor no es válido.", request, null);
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<ApiError> handleMissingParam(MissingServletRequestParameterException ex, HttpServletRequest request) {
        return build(HttpStatus.BAD_REQUEST, "Falta un dato obligatorio: " + label(ex.getParameterName()) + ".", request, null);
    }

    @ExceptionHandler(MissingServletRequestPartException.class)
    public ResponseEntity<ApiError> handleMissingPart(MissingServletRequestPartException ex, HttpServletRequest request) {
        return build(HttpStatus.BAD_REQUEST, "Falta un dato obligatorio: " + label(ex.getRequestPartName()) + ".", request, null);
    }

    @ExceptionHandler({IllegalArgumentException.class, java.time.format.DateTimeParseException.class})
    public ResponseEntity<ApiError> handleBadRequest(Exception ex, HttpServletRequest request) {
        log.debug("Bad request on {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMessage());
        return build(HttpStatus.BAD_REQUEST, "Los datos enviados no son válidos. Revisa el formulario.", request, null);
    }

    /** The upload arrived incomplete: typical on a phone with poor coverage. */
    @ExceptionHandler(org.springframework.web.multipart.MultipartException.class)
    public ResponseEntity<ApiError> handleMultipart(org.springframework.web.multipart.MultipartException ex, HttpServletRequest request) {
        if (ex instanceof MaxUploadSizeExceededException tooBig) {
            return handleMaxUpload(tooBig, request);
        }
        log.warn("Broken upload on {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMessage());
        return build(HttpStatus.BAD_REQUEST,
                "La subida se ha interrumpido (conexión inestable). Inténtalo de nuevo con buena cobertura o WiFi.", request, null);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ApiError> handleMaxUpload(MaxUploadSizeExceededException ex, HttpServletRequest request) {
        return build(HttpStatus.PAYLOAD_TOO_LARGE, "El archivo es demasiado grande. Prueba con uno más pequeño.", request, null);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiError> handleMethod(HttpRequestMethodNotSupportedException ex, HttpServletRequest request) {
        return build(HttpStatus.METHOD_NOT_ALLOWED, "Esta operación no está permitida.", request, null);
    }

    /** A body in a format the endpoint doesn't take (bots, old app versions): 415, not a 500 with a stack trace. */
    @ExceptionHandler(org.springframework.web.HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ApiError> handleMediaType(org.springframework.web.HttpMediaTypeNotSupportedException ex,
                                                    HttpServletRequest request) {
        log.debug("Unsupported content type on {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMessage());
        return build(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "El formato de los datos enviados no es válido.", request, null);
    }

    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<ApiError> handleIntegrity(org.springframework.dao.DataIntegrityViolationException ex,
                                                    HttpServletRequest request) {
        log.warn("Data integrity violation on {} {}: {}", request.getMethod(), request.getRequestURI(),
                ex.getMostSpecificCause().getMessage());
        return build(HttpStatus.CONFLICT, "La operación no es posible porque hay datos relacionados", request, null);
    }

    @ExceptionHandler(org.springframework.orm.ObjectOptimisticLockingFailureException.class)
    public ResponseEntity<ApiError> handleOptimisticLock(RuntimeException ex, HttpServletRequest request) {
        return build(HttpStatus.CONFLICT, "Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo.", request, null);
    }

    /** Internal problem (storage, e-mail, keys…): logged, never shown as-is to the user. */
    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ApiError> handleIllegalState(IllegalStateException ex, HttpServletRequest request) {
        logError("Internal error", request, ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "Ha ocurrido un error inesperado. Inténtalo de nuevo.", request, null);
    }

    /**
     * The client went away while a file (photo, video, PDF) was being sent — very common on phones
     * (scrolling, leaving the page, weak signal). Nothing can be written back, so it is not an error.
     */
    @ExceptionHandler(AsyncRequestNotUsableException.class)
    public void handleClientGone(AsyncRequestNotUsableException ex, HttpServletRequest request) {
        log.debug("Client disconnected during {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMessage());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleGeneric(Exception ex, HttpServletRequest request, HttpServletResponse response) {
        if (isClientAbort(ex)) {
            log.debug("Client disconnected during {} {}", request.getMethod(), request.getRequestURI());
            return null;
        }
        logError("Unexpected error", request, ex);
        if (response.isCommitted()) {
            // Part of a file was already sent: an error body can't be added any more.
            return null;
        }
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "Ha ocurrido un error inesperado. Inténtalo de nuevo.", request, null);
    }

    /**
     * Server errors (500) at ERROR level, with the request as separate fields in the JSON logs
     * (http.method, url.path, user.name) so they can be filtered in Cloudflare or CloudWatch.
     */
    private static void logError(String what, HttpServletRequest request, Exception ex) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        String user = auth != null && auth.isAuthenticated() && !(auth instanceof AnonymousAuthenticationToken)
                ? auth.getName() : "-";
        log.atError()
                .addKeyValue("http.method", request.getMethod())
                .addKeyValue("url.path", request.getRequestURI())
                .addKeyValue("http.status", 500)
                .addKeyValue("user.name", user)
                .setCause(ex)
                .log("{} on {} {}", what, request.getMethod(), request.getRequestURI());
    }

    /** Broken pipe / connection reset while streaming a response (Tomcat's ClientAbortException). */
    private static boolean isClientAbort(Throwable ex) {
        for (Throwable t = ex; t != null; t = t.getCause()) {
            if (t.getClass().getSimpleName().equals("ClientAbortException")) {
                return true;
            }
            if (t instanceof IOException && t.getMessage() != null) {
                String m = t.getMessage().toLowerCase();
                if (m.contains("broken pipe") || m.contains("connection reset") || m.contains("connection was aborted")
                        || m.contains("conexión establecida fue anulada")) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Framework default messages start in lower case and don't name the field: add it. */
    private static String readable(String field, String message) {
        if (message == null || message.isBlank()) {
            return label(field) + ": valor no válido.";
        }
        return Character.isLowerCase(message.charAt(0)) ? label(field) + ": " + message + "." : message;
    }

    private static final Map<String, String> LABELS = Map.ofEntries(
            Map.entry("firstName", "Nombre"), Map.entry("lastName", "Apellidos"), Map.entry("name", "Nombre"),
            Map.entry("email", "Email"), Map.entry("phone", "Teléfono"), Map.entry("username", "Usuario"),
            Map.entry("password", "Contraseña"), Map.entry("newPassword", "Nueva contraseña"),
            Map.entry("currentPassword", "Contraseña actual"), Map.entry("birthDate", "Fecha de nacimiento"),
            Map.entry("weight", "Peso"), Map.entry("weightKg", "Peso"), Map.entry("heightCm", "Altura"),
            Map.entry("price", "Precio"), Map.entry("amount", "Importe"), Map.entry("title", "Título"),
            Map.entry("description", "Descripción"), Map.entry("notes", "Notas"), Map.entry("comments", "Comentarios"),
            Map.entry("content", "Texto"), Map.entry("message", "Mensaje"), Map.entry("date", "Fecha"),
            Map.entry("performedOn", "Fecha"), Map.entry("startDate", "Fecha de inicio"), Map.entry("endDate", "Fecha de fin"),
            Map.entry("planId", "Plan"), Map.entry("clientId", "Cliente"), Map.entry("objective", "Objetivo"),
            Map.entry("sets", "Series"), Map.entry("reps", "Repeticiones"), Map.entry("file", "Archivo"),
            Map.entry("files", "Archivos"), Map.entry("photos", "Fotos"), Map.entry("iban", "IBAN"),
            Map.entry("holder", "Titular"), Map.entry("billingPeriod", "Periodo de pago"), Map.entry("sex", "Sexo"),
            // Check-in
            Map.entry("energyLevel", "Nivel de energía"), Map.entry("dietAdherence", "Cumplimiento de la dieta"),
            Map.entry("trainingAdherence", "Cumplimiento del entreno"), Map.entry("pose", "Pose"), Map.entry("poses", "Poses"),
            // Routines: exercises and their blocks (series types)
            Map.entry("exercises", "Ejercicios"), Map.entry("exerciseName", "Ejercicio"), Map.entry("orderIndex", "Orden"),
            Map.entry("dayNumber", "Día"), Map.entry("dayName", "Nombre del día"), Map.entry("warmUpSets", "Aproximaciones"),
            Map.entry("approxReps", "Reps aprox."), Map.entry("muscleGroup", "Grupo muscular"), Map.entry("blocks", "Bloques"),
            Map.entry("type", "Tipo"), Map.entry("subtitle", "Subtítulo"), Map.entry("rir", "RIR"),
            Map.entry("restSeconds", "Descanso"), Map.entry("tempoUp", "Tempo concéntrico"), Map.entry("tempoDown", "Tempo excéntrico"),
            Map.entry("miniSets", "Mini-series"), Map.entry("miniRestSeconds", "Descanso entre mini-series"),
            Map.entry("sameWeight", "Mismo peso"), Map.entry("rirFinal", "RIR final"), Map.entry("dropPercent", "% de reducción"),
            Map.entry("drops", "Bajadas"), Map.entry("finalReps", "Reps finales"), Map.entry("activationReps", "Reps de activación"),
            Map.entry("miniSetCount", "Mini-series por serie"), Map.entry("miniReps", "Reps por mini-serie"),
            Map.entry("partnerExercise", "Ejercicio B"), Map.entry("partnerReps", "Reps B"),
            Map.entry("holdSeconds", "Tiempo de contracción"), Map.entry("durationSeconds", "Tiempo"),
            Map.entry("minReps", "Reps mínimas"), Map.entry("fields", "Campos"), Map.entry("label", "Etiqueta"),
            Map.entry("value", "Valor"), Map.entry("note", "Nota"));

    /** Human name of a request field ("birthDate" → "Fecha de nacimiento", "dayNumber" → "Day number"). */
    static String label(String field) {
        if (field == null || field.isBlank()) {
            return "Dato";
        }
        String last = field.contains(".") ? field.substring(field.lastIndexOf('.') + 1) : field;
        last = last.replaceAll("\\[\\d+]", "");
        String known = LABELS.get(last);
        if (known != null) {
            return known;
        }
        String words = last.replaceAll("([a-z])([A-Z])", "$1 $2").toLowerCase();
        return Character.toUpperCase(words.charAt(0)) + words.substring(1);
    }

    private ResponseEntity<ApiError> build(HttpStatus status, String message, HttpServletRequest request,
                                           Map<String, String> fieldErrors) {
        if (status == HttpStatus.BAD_REQUEST) {
            log.warn("400 on {} {}: {}{}", request.getMethod(), request.getRequestURI(), message,
                    fieldErrors == null ? "" : " " + fieldErrors);
        }
        ApiError error = new ApiError(
                Instant.now(),
                status.value(),
                status.getReasonPhrase(),
                message,
                request.getRequestURI(),
                fieldErrors
        );
        // Explicit JSON: a file endpoint may already have set image/png or video/mp4 on the response.
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(error);
    }
}
