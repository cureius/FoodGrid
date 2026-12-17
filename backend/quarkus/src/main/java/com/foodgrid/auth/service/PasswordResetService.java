package com.foodgrid.auth.service;

import com.foodgrid.auth.model.PasswordResetChallenge;
import com.foodgrid.auth.repo.PasswordResetChallengeRepository;
import com.foodgrid.common.exception.AuthenticationException;
import com.foodgrid.common.exception.BusinessException;
import com.foodgrid.common.exception.ResourceNotFoundException;
import com.foodgrid.common.util.Ids;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import org.jboss.logging.Logger;

import java.time.Duration;
import java.time.Instant;

/**
 * Shared "forgot credential" OTP flow used by both admin password reset and
 * employee PIN reset. An OTP is emailed to the account's address; once verified
 * the caller is handed back the challenge (with accountType/accountId) so it
 * can update the actual credential (password hash or PIN hash) itself.
 */
@ApplicationScoped
public class PasswordResetService {

  private static final Logger LOG = Logger.getLogger(PasswordResetService.class);
  private static final int OTP_LENGTH = 6;
  private static final Duration OTP_TTL = Duration.ofMinutes(10);
  private static final int MAX_ATTEMPTS = 5;
  private static final int MAX_RESENDS = 5;

  @Inject PasswordResetChallengeRepository repository;
  @Inject PinHasher pinHasher;
  @Inject OtpService otpService;

  @Transactional
  public PasswordResetChallenge requestReset(final String accountType, final String accountId, final String email,
                                              final String credentialLabel) {
    final String otp = otpService.generateOtp(OTP_LENGTH);

    final PasswordResetChallenge ch = new PasswordResetChallenge();
    ch.id = Ids.uuid();
    ch.accountType = accountType;
    ch.accountId = accountId;
    ch.email = email;
    ch.otpHash = pinHasher.hash(otp);
    ch.expiresAt = Instant.now().plus(OTP_TTL);
    ch.createdAt = Instant.now();
    repository.persist(ch);

    otpService.sendPasswordResetEmail(email, otp, credentialLabel);
    LOG.infof("Password reset requested for accountType=%s, accountId=%s", accountType, accountId);

    return ch;
  }

  @Transactional
  public PasswordResetChallenge resend(final String challengeId, final String credentialLabel) {
    final PasswordResetChallenge ch = repository.findByIdOptional(challengeId)
      .orElseThrow(() -> ResourceNotFoundException.challenge(challengeId));

    if (ch.consumedAt != null) {
      throw BusinessException.challengeAlreadyUsed(challengeId);
    }
    if (ch.expiresAt.isBefore(Instant.now())) {
      throw BusinessException.challengeExpired(challengeId);
    }
    if (ch.resendCount >= MAX_RESENDS) {
      throw AuthenticationException.tooManyAttempts();
    }

    final String otp = otpService.generateOtp(OTP_LENGTH);
    ch.otpHash = pinHasher.hash(otp);
    ch.resendCount = ch.resendCount + 1;
    repository.persist(ch);

    otpService.sendPasswordResetEmail(ch.email, otp, credentialLabel);

    return ch;
  }

  /**
   * Verifies the OTP for the given challenge and, if valid, marks it consumed and
   * returns it. Throws if the challenge is missing, for the wrong account type,
   * already used, expired, over the attempt limit, or the OTP doesn't match.
   */
  @Transactional
  public PasswordResetChallenge verifyAndConsume(final String challengeId, final String otp, final String expectedAccountType) {
    final PasswordResetChallenge ch = repository.findByIdOptional(challengeId)
      .orElseThrow(() -> ResourceNotFoundException.challenge(challengeId));

    if (!ch.accountType.equals(expectedAccountType)) {
      throw ResourceNotFoundException.challenge(challengeId);
    }
    if (ch.consumedAt != null) {
      throw BusinessException.challengeAlreadyUsed(challengeId);
    }
    if (ch.expiresAt.isBefore(Instant.now())) {
      throw BusinessException.challengeExpired(challengeId);
    }
    if (ch.attempts >= MAX_ATTEMPTS) {
      throw AuthenticationException.tooManyAttempts();
    }

    if (!pinHasher.matches(otp, ch.otpHash)) {
      ch.attempts = ch.attempts + 1;
      repository.persist(ch);
      throw AuthenticationException.invalidOtp();
    }

    ch.consumedAt = Instant.now();
    repository.persist(ch);

    return ch;
  }
}
