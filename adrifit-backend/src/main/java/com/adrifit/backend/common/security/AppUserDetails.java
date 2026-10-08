package com.adrifit.backend.common.security;

import java.util.Collection;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.User;

/** Spring Security user plus the token version its sessions must carry (see JwtService). */
public class AppUserDetails extends User {

    private final int tokenVersion;

    public AppUserDetails(String username, String password, Collection<? extends GrantedAuthority> authorities,
                          int tokenVersion) {
        super(username, password, authorities);
        this.tokenVersion = tokenVersion;
    }

    public int getTokenVersion() {
        return tokenVersion;
    }
}
