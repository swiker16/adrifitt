package com.adrifit.backend.testimonial.repository;

import com.adrifit.backend.testimonial.domain.Testimonial;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TestimonialRepository extends JpaRepository<Testimonial, Long> {

    Optional<Testimonial> findByClientId(Long clientId);

    boolean existsByClientId(Long clientId);

    List<Testimonial> findByVisibleTrueOrderByCreatedAtDesc();

    /** Public reviews (website): never from test clients. */
    @org.springframework.data.jpa.repository.Query("SELECT t FROM Testimonial t WHERE t.visible = true AND t.clientId IN "
            + "(SELECT c.id FROM Client c WHERE c.sandbox = false) ORDER BY t.createdAt DESC")
    List<Testimonial> findPublicReal();

    List<Testimonial> findAllByOrderByCreatedAtDesc();

    /** Reviews waiting for the trainer's approval (of the current space). */
    long countByReviewedAtIsNull();
}
