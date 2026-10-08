package com.adrifit.backend.email.repository;

import com.adrifit.backend.email.domain.EmailMessage;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface EmailMessageRepository extends JpaRepository<EmailMessage, Long> {

    List<EmailMessage> findTop200ByOrderByCreatedAtDesc();

    List<EmailMessage> findByClientIdOrderByCreatedAtDesc(Long clientId);

    /** Without a client, the e-mail's own flag decides its space (see the filter on EmailMessage). */
    @Modifying
    @Query("UPDATE EmailMessage e SET e.clientId = NULL, e.sandbox = :sandbox WHERE e.clientId = :clientId")
    void detachClient(Long clientId, boolean sandbox);
}
