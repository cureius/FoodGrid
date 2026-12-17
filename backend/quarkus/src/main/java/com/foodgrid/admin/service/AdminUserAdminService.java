package com.foodgrid.admin.service;

import com.foodgrid.admin.dto.*;
import com.foodgrid.admin.model.AdminUser;
import com.foodgrid.admin.repo.AdminUserRepository;
import com.foodgrid.admin.repo.AdminUserRoleRepository;
import com.foodgrid.auth.service.PinHasher;
import com.foodgrid.common.util.Ids;
import io.quarkus.security.identity.SecurityIdentity;
import org.eclipse.microprofile.jwt.JsonWebToken;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.NotFoundException;

import java.util.List;
import java.util.Set;

@ApplicationScoped
public class AdminUserAdminService {

  private static final Set<String> ALLOWED_ROLES = Set.of("ADMIN", "MANAGER");

  @Inject AdminUserRepository adminUserRepository;
  @Inject AdminUserRoleRepository roleRepository;
  @Inject PinHasher pinHasher;
  @Inject SecurityIdentity identity;
  @Inject JsonWebToken jwt;

  public List<AdminUserResponse> list(String outletId) {
    String tokenOutletId = claim("outletId");

    if (tokenOutletId != null && !tokenOutletId.isBlank()) {
      outletId = tokenOutletId;
    }

    List<AdminUser> admins;
    if (outletId == null || outletId.isBlank()) {
      admins = adminUserRepository.listAll();
    } else {
      admins = adminUserRepository.list("outletId", outletId);
    }

    return admins.stream().map(a -> toResponse(a, roleRepository.listRoles(a.id))).toList();
  }

  @Transactional
  public AdminUserResponse bootstrap(AdminUserCreateRequest req) {
    adminUserRepository.findByEmail(req.email()).ifPresent(u -> {
      throw new BadRequestException("Email already exists");
    });

    AdminUser a = new AdminUser();
    a.id = Ids.uuid();
    a.email = req.email();
    a.passwordHash = pinHasher.hash(req.password());
    a.displayName = req.displayName();
    a.status = parseStatus(req.status());

    adminUserRepository.persist(a);

    // Assign ADMIN role for bootstrap user
    roleRepository.replaceRoles(a.id, List.of("ADMIN"));

    List<String> roles = roleRepository.listRoles(a.id);
    return toResponse(a, roles);
  }

  @Transactional
  public AdminUserResponse create(AdminUserCreateRequest req) {
    String adminId = claim("sub");
    if (adminId == null || adminId.isBlank()) {
      throw new BadRequestException("Only authenticated users can create admins");
    }

    adminUserRepository.findByEmail(req.email()).ifPresent(u -> {
      throw new BadRequestException("Email already exists");
    });

    AdminUser a = new AdminUser();
    a.id = Ids.uuid();
    a.email = req.email();
    a.passwordHash = pinHasher.hash(req.password());
    a.displayName = req.displayName();
    a.status = parseStatus(req.status());

    adminUserRepository.persist(a);

    List<String> roles = roleRepository.listRoles(a.id);
    return toResponse(a, roles);
  }

  @Transactional
  public AdminUserResponse update(String adminUserId, AdminUserUpdateRequest req) {
    AdminUser a = adminUserRepository.findByIdOptional(adminUserId)
      .orElseThrow(() -> new NotFoundException("Admin user not found"));

    a.email = req.email();
    a.displayName = req.displayName();
    a.status = parseStatus(req.status());

    if (req.password() != null && !req.password().isBlank()) {
      a.passwordHash = pinHasher.hash(req.password());
    }

    adminUserRepository.persist(a);

    return toResponse(a, roleRepository.listRoles(a.id));
  }

  @Transactional
  public void delete(String adminUserId) {
    AdminUser a = adminUserRepository.findByIdOptional(adminUserId)
      .orElseThrow(() -> new NotFoundException("Admin user not found"));

    roleRepository.replaceRoles(adminUserId, List.of());
    adminUserRepository.delete(a);
  }

  @Transactional
  public AdminUserResponse updateRoles(String adminUserId, AdminUserRolesUpdateRequest req) {
    AdminUser a = adminUserRepository.findByIdOptional(adminUserId)
      .orElseThrow(() -> new NotFoundException("Admin user not found"));

    for (String r : req.roles()) {
      if (r == null || !ALLOWED_ROLES.contains(r)) {
        throw new BadRequestException("Invalid role");
      }
    }

    roleRepository.replaceRoles(adminUserId, req.roles());

    return toResponse(a, roleRepository.listRoles(adminUserId));
  }

  private String claim(String name) {
    // Prefer the JWT claim: the SecurityIdentity's attributes map is never
    // populated with custom claims (only RolesAugmentor touches it, and only
    // for roles), so reading identity.getAttributes() alone always returned null.
    if (jwt != null) {
      try {
        final Object c = jwt.getClaim(name);
        if (c != null) {
          final String s = c.toString();
          if (!s.isBlank()) return s;
        }
      } catch (final Exception ignored) { }
    }
    final Object v = identity.getAttributes().get(name);
    return v == null ? null : v.toString();
  }

  private static AdminUser.Status parseStatus(String status) {
    if (status == null || status.isBlank()) return AdminUser.Status.ACTIVE;
    try {
      return AdminUser.Status.valueOf(status);
    } catch (IllegalArgumentException ex) {
      throw new BadRequestException("Invalid status");
    }
  }

  private static AdminUserResponse toResponse(AdminUser a, List<String> roles) {
    return new AdminUserResponse(a.id, null, a.email, a.displayName, a.status.name(), roles);
  }
}
