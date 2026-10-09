package com.adrifit.backend.testimonial.repository;

import com.adrifit.backend.testimonial.domain.Testimonial;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TestimonialRepository extends JpaRepository<Testimonial, Long> {

    Optional<Testimonial> findByClientId(Long clientId);

    boolean existsByClientId(Long clientId);

    List<Testimonial> findByVisibleTrueOrderByCreatedAtDesc();

    /** Public reviews (website): never from test clients. */
    @Query("SELECT t FROM Testimonial t WHERE t.visible = true AND t.clientId IN "
            + "(SELECT c.id FROM Client c WHERE c.sandbox = false) "
            + "ORDER BY t.pinned DESC, t.displayOrder ASC, t.createdAt DESC")
    List<Testimonial> findPublicReal();

    /** The given reviews, only those of clients of that space (one query, whatever the filter). */
    @Query("SELECT t FROM Testimonial t WHERE t.id IN :ids AND t.clientId IN "
            + "(SELECT c.id FROM Client c WHERE c.sandbox = :sandbox)")
    List<Testimonial> findAllInSpace(@Param("ids") Collection<Long> ids, @Param("sandbox") boolean sandbox);

    /** Only one featured review per space. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Testimonial t SET t.pinned = false WHERE t.pinned = true AND t.id <> :keepId AND t.clientId IN "
            + "(SELECT c.id FROM Client c WHERE c.sandbox = :sandbox)")
    int unpinOthers(@Param("keepId") Long keepId, @Param("sandbox") boolean sandbox);

    List<Testimonial> findAllByOrderByCreatedAtDesc();

    /** Reviews waiting for the trainer's approval (of the current space). */
    long countByReviewedAtIsNull();
}
