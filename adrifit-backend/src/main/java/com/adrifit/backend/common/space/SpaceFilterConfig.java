package com.adrifit.backend.common.space;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.Session;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.NonNull;
import org.springframework.orm.jpa.JpaTransactionManager;

/**
 * Applies the trainer's space to every database query: each transaction of a trainer request enables
 * the Hibernate filter "space" (declared on Client and on everything that belongs to a client), so
 * lists, counts and searches only return his space. Hibernate filters don't apply to lookups by id:
 * those go through {@link SpaceGuard} in the services ({@link ClientSpaceInterceptor} also checks the
 * ids in the URL, as an extra layer).
 */
@Configuration
public class SpaceFilterConfig {

    public static final String FILTER = "space";

    @Bean
    public JpaTransactionManager transactionManager(EntityManagerFactory emf, SpaceContext space) {
        return new JpaTransactionManager(emf) {
            @Override
            @NonNull
            protected EntityManager createEntityManagerForTransaction() {
                EntityManager em = super.createEntityManagerForTransaction();
                space.trainerSpace().ifPresent(sandbox ->
                        em.unwrap(Session.class).enableFilter(FILTER).setParameter("sandbox", sandbox));
                return em;
            }
        };
    }
}
