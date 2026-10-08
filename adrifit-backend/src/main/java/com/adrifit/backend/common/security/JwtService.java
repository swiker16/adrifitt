package com.adrifit.backend.common.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.util.Base64;
import java.util.Date;
import java.util.Map;
import javax.crypto.SecretKey;
import org.springframework.stereotype.Service;

@Service
public class JwtService {

    /** User's token version when the token was issued (see User.tokenVersion). */
    public static final String TOKEN_VERSION_CLAIM = "tv";

    private final SecretKey signingKey;
    private final long expirationMs;

    public JwtService(JwtProperties properties) {
        byte[] keyBytes = Base64.getDecoder().decode(properties.getSecret());
        this.signingKey = Keys.hmacShaKeyFor(keyBytes);
        this.expirationMs = properties.getExpirationMs();
    }

    public String generateToken(String username, Map<String, Object> claims) {
        Date now = new Date();
        Date expiry = new Date(now.getTime() + expirationMs);
        return Jwts.builder()
                .claims(claims)
                .subject(username)
                .issuedAt(now)
                .expiration(expiry)
                .signWith(signingKey)
                .compact();
    }

    /**
     * Signed (checked by {@link #parseClaims}), not expired, for this user and issued with the user's
     * current token version: a new password makes the older tokens invalid.
     */
    public boolean isTokenValid(Claims claims, String username, int currentTokenVersion) {
        return claims.getSubject().equals(username) && claims.getExpiration().after(new Date())
                && tokenVersion(claims) == currentTokenVersion;
    }

    /** Tokens issued before the version existed have no claim: they count as version 0. */
    public static int tokenVersion(Claims claims) {
        return claims.get(TOKEN_VERSION_CLAIM) instanceof Number n ? n.intValue() : 0;
    }

    /** @throws io.jsonwebtoken.JwtException when the signature is wrong or the token has expired */
    public Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(signingKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }
}
