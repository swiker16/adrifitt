package com.adrifit.backend.common.space;

import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.diet.repository.DietRepository;
import com.adrifit.backend.lead.repository.LeadRepository;
import com.adrifit.backend.recipe.repository.RecipeRepository;
import com.adrifit.backend.workout.repository.WorkoutRepository;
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
 * {@code /api/messages/clients/{id}}…): answered as not found. Only an extra layer over the URL: the
 * services check every lookup by id themselves with {@link SpaceGuard}.
 */
@Configuration
public class ClientSpaceInterceptor implements WebMvcConfigurer, HandlerInterceptor {

    private static final Pattern CLIENT_IN_PATH = Pattern.compile("^/api/(?:[\\w-]+/)*clients/(\\d+)(?:/.*)?$");
    private static final Pattern WORKOUT_IN_PATH = Pattern.compile("^/api/workouts/(\\d+)(?:/.*)?$");
    private static final Pattern LEAD_IN_PATH = Pattern.compile("^/api/leads/(\\d+)(?:/.*)?$");
    private static final Pattern DIET_IN_PATH = Pattern.compile("^/api/trainer/diets/(\\d+)(?:/.*)?$");
    private static final Pattern RECIPE_IN_PATH = Pattern.compile("^/api/(?:trainer/)?recipes/(\\d+)(?:/.*)?$");

    private final SpaceContext space;
    private final ClientRepository clients;
    private final WorkoutRepository workouts;
    private final DietRepository diets;
    private final LeadRepository leads;
    private final RecipeRepository recipes;

    public ClientSpaceInterceptor(SpaceContext space, ClientRepository clients, WorkoutRepository workouts, DietRepository diets,
                                  LeadRepository leads, RecipeRepository recipes) {
        this.recipes = recipes;
        this.leads = leads;
        this.space = space;
        this.clients = clients;
        this.workouts = workouts;
        this.diets = diets;
    }

    @Override
    public void addInterceptors(@NonNull InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/**");
    }

    @Override
    public boolean preHandle(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response, @NonNull Object handler) {
        if (space.trainerSpace().isEmpty()) {
            return true;
        }
        String uri = request.getRequestURI();
        // existsById is a query (not a lookup by id), so the space filter applies to it.
        Matcher m = CLIENT_IN_PATH.matcher(uri);
        if (m.matches() && !clients.existsById(Long.valueOf(m.group(1)))) {
            throw new ResourceNotFoundException("No se ha encontrado el cliente (puede que se haya eliminado)");
        }
        m = WORKOUT_IN_PATH.matcher(uri);
        if (m.matches() && !workouts.existsById(Long.valueOf(m.group(1)))) {
            throw new ResourceNotFoundException("No se ha encontrado la rutina (puede que se haya eliminado)");
        }
        m = DIET_IN_PATH.matcher(uri);
        if (m.matches() && !diets.existsById(Long.valueOf(m.group(1)))) {
            throw new ResourceNotFoundException("No se ha encontrado la dieta (puede que se haya eliminado)");
        }
        m = RECIPE_IN_PATH.matcher(uri);
        if (m.matches() && !recipes.existsById(Long.valueOf(m.group(1)))) {
            throw new ResourceNotFoundException("No se ha encontrado la receta (puede que se haya eliminado)");
        }
        m = LEAD_IN_PATH.matcher(uri);
        if (m.matches() && !leads.existsById(Long.valueOf(m.group(1)))) {
            throw new ResourceNotFoundException("No se ha encontrado la solicitud");
        }
        return true;
    }
}
