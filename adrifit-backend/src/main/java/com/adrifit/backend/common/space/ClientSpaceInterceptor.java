package com.adrifit.backend.common.space;

import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.NonNull;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * A trainer can't open a client of the other space by its id ({@code /api/clients/{id}/...},
 * {@code /api/messages/clients/{id}}…): answered as not found.
 */
@Configuration
public class ClientSpaceInterceptor implements WebMvcConfigurer, HandlerInterceptor {

    private static final Pattern CLIENT_IN_PATH = Pattern.compile("^/api/(?:[\\w-]+/)*clients/(\\d+)(?:/.*)?$");

    private final SpaceContext space;
    private final ClientRepository clients;

    public ClientSpaceInterceptor(SpaceContext space, ClientRepository clients) {
        this.space = space;
        this.clients = clients;
    }

    @Override
    public void addInterceptors(@NonNull InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/**");
    }

    @Override
    public boolean preHandle(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response, @NonNull Object handler) {
        Matcher m = CLIENT_IN_PATH.matcher(request.getRequestURI());
        // existsById is a query (not a lookup by id), so the space filter applies to it.
        if (m.matches() && space.trainerSpace().isPresent() && !clients.existsById(Long.valueOf(m.group(1)))) {
            throw new ResourceNotFoundException("No se ha encontrado el cliente (puede que se haya eliminado)");
        }
        return true;
    }
}
