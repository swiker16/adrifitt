package com.adrifit.backend.email.repository;

import com.adrifit.backend.email.domain.EmailMessage;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EmailMessageRepository extends JpaRepository<EmailMessage, Long> {

    List<EmailMessage> findTop200ByOrderByCreatedAtDesc();

    List<EmailMessage> findByClientIdOrderByCreatedAtDesc(Long clientId);
}
