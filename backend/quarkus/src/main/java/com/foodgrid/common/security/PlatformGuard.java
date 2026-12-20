package com.foodgrid.common.security;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.ForbiddenException;
import org.eclipse.microprofile.jwt.JsonWebToken;

/**
 * Guards platform-owner (super admin) functionality.
 *
 * Note: {@code RolesAugmentor} grants every admin-type login the ADMIN / CLIENT_ADMIN / TENANT_ADMIN roles, so
 * {@code @RolesAllowed} cannot tell a restaurant owner from the platform owner. The real, signed {@code groups}
 * claim can: only the platform owner's token carries TENANT_ADMIN there.
 */
@ApplicationScoped
public class PlatformGuard {

  public record PlatformUser(String id, String name, String email) {}

  @Inject JsonWebToken jwt;

  public boolean isPlatformAdmin() {
    try {
      if (jwt == null || jwt.getRawToken() == null) return false;
      final Object type = jwt.getClaim("principalType");
      return type != null && "ADMIN".equalsIgnoreCase(type.toString())
        && jwt.getGroups() != null && jwt.getGroups().contains("TENANT_ADMIN");
    } catch (final Exception e) {
      return false;
    }
  }

  public PlatformUser require() {
    if (!isPlatformAdmin()) throw new ForbiddenException("Platform administrators only");
    final Object name = jwt.getClaim("displayName");
    final Object email = jwt.getClaim("email");
    return new PlatformUser(jwt.getSubject(), name == null ? "Support" : name.toString(), email == null ? null : email.toString());
  }
}
