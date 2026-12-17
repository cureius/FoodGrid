package com.foodgrid.auth.model;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

import java.time.Instant;

/**
 * A short-lived, OTP-gated challenge used to reset a login credential
 * (an AdminUser's password, or an Employee's PIN) without knowing the old one.
 *
 * One table backs both account types; accountType + accountId identify which
 * credential gets updated once the OTP is verified.
 */
@Entity
@Table(name = "password_reset_challenges")
public class PasswordResetChallenge extends PanacheEntityBase {

  public static final String ACCOUNT_TYPE_ADMIN = "ADMIN";
  public static final String ACCOUNT_TYPE_EMPLOYEE = "EMPLOYEE";

  @Id
  @Column(length = 36)
  public String id;

  @Column(name = "account_type", nullable = false, length = 20)
  public String accountType;

  @Column(name = "account_id", nullable = false, length = 36)
  public String accountId;

  @Column(nullable = false, length = 255)
  public String email;

  @Column(name = "otp_hash", nullable = false, length = 255)
  public String otpHash;

  @Column(name = "expires_at", nullable = false)
  public Instant expiresAt;

  @Column(name = "consumed_at")
  public Instant consumedAt;

  @Column(name = "resend_count", nullable = false)
  public int resendCount;

  @Column(nullable = false)
  public int attempts;

  @Column(name = "created_at", nullable = false)
  public Instant createdAt;
}
