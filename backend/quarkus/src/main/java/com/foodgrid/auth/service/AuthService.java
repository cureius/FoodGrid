package com.foodgrid.auth.service;

import com.foodgrid.auth.dto.*;
import com.foodgrid.auth.model.*;
import com.foodgrid.auth.repo.*;
import com.foodgrid.common.audit.AuditLogService;
import com.foodgrid.common.exception.*;
import com.foodgrid.common.logging.AppLogger;
import com.foodgrid.common.security.JwtIssuer;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import org.jboss.logging.Logger;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;

@ApplicationScoped
public class AuthService {

  private static final Logger LOG = Logger.getLogger(AuthService.class);
  private static final int PIN_LENGTH = 6;
  private static final Duration OTP_TTL = Duration.ofMinutes(10);

  @Inject DeviceRepository deviceRepository;
  @Inject OutletRepository outletRepository;
  @Inject EmployeeRepository employeeRepository;
  @Inject EmployeeCredentialRepository credentialRepository;
  @Inject EmployeeRoleRepository roleRepository;

  @org.eclipse.microprofile.config.inject.ConfigProperty(name = "foodgrid.auth.enforce-device-outlet", defaultValue = "true")
  boolean enforceDeviceOutlet;
  @Inject ShiftRepository shiftRepository;
  @Inject ShiftSessionRepository sessionRepository;
  @Inject ScheduleRepository scheduleRepository;
  @Inject PinOtpChallengeRepository otpRepository;

  @Inject PinHasher pinHasher;
  @Inject OtpService otpService;
  @Inject JwtIssuer jwtIssuer;
  @Inject AuditLogService audit;
  @Inject AppLogger appLogger;
  @Inject PasswordResetService passwordResetService;

  private static final String PIN_CREDENTIAL_LABEL = "PIN";

  @Transactional
  public LoginContextResponse getLoginContext(final String deviceCode, final String email) {
    appLogger.info(LOG, "DEBUG: Getting login context for email=%s, deviceCode=%s", email, deviceCode);

    // Find employee by email to determine outlet
    final Employee employee = employeeRepository.findByEmail(email)
      .orElseThrow(() -> ResourceNotFoundException.employeeByEmail(email));

    final String outletId = employee.outletId;

    final PosDevice device = deviceRepository.findByDeviceCode(deviceCode)
      .orElseGet(() -> {
        // Auto-register device for the employee's outlet
        outletRepository.findByIdOptional(outletId)
          .orElseThrow(() -> ResourceNotFoundException.outlet(outletId));

        final PosDevice d = new PosDevice();
        d.id = com.foodgrid.common.util.Ids.uuid();
        d.outletId = outletId;
        d.deviceCode = deviceCode;
        d.name = null;
        deviceRepository.persist(d);
        appLogger.info(LOG, "Auto-registered new device deviceCode=%s for outlet=%s", deviceCode, outletId);
        return d;
      });

    // Ensure device is associated with the employee's outlet
    ensureDeviceOutlet(device, outletId, "DEVICE_OUTLET_MISMATCH");

    final Outlet outlet = outletRepository.findByIdOptional(outletId)
      .orElseThrow(() -> ResourceNotFoundException.outlet(outletId));

    final ZoneId zone = ZoneId.of(outlet.timezone);

    final List<EmployeeListItem> employees = employeeRepository.listByOutlet(outletId).stream()
      .map(e -> {
        final var schedule = scheduleRepository.findTodaySchedule(e.id, outletId).orElse(null);
        ShiftTimeRange tr = null;
        if (schedule != null) {
          final String startTime = schedule.startAt.toInstant().atZone(zone).toLocalTime().toString();
          final String endTime = schedule.endAt.toInstant().atZone(zone).toLocalTime().toString();
          tr = new ShiftTimeRange(startTime, endTime);
        }
        return new EmployeeListItem(e.id, e.displayName, e.avatarUrl, tr);
      })
      .toList();

    return new LoginContextResponse(
      new OutletDto(outlet.id, outlet.name, outlet.timezone, outlet.serviceMode == null ? "CAFE" : outlet.serviceMode.name(), outlet.kotEnabled, outlet.defaultStaffPage == null ? "DASHBOARD" : outlet.defaultStaffPage.name()),
      employees,
      employee.id
    );
  }

  /**
   * A terminal (device code) is bound to one outlet. With {@code foodgrid.auth.enforce-device-outlet=true}
   * (the default) a mismatch is rejected. With it set to false (env FOODGRID_ENFORCE_DEVICE_OUTLET=false)
   * the check is skipped and the device is re-bound to the employee's outlet.
   */
  private void ensureDeviceOutlet(final PosDevice device, final String outletId, final String event) {
    if (device.outletId.equals(outletId)) return;
    if (!enforceDeviceOutlet) {
      appLogger.info(LOG, "Device-outlet check disabled: re-binding device %s from outlet %s to %s", device.deviceCode, device.outletId, outletId);
      device.outletId = outletId;
      deviceRepository.persist(device);
      return;
    }
    appLogger.logSecurityWarning(LOG, event, "deviceCode=" + device.deviceCode + ", expected=" + outletId + ", actual=" + device.outletId);
    throw AuthorizationException.deviceMismatch();
  }

  @Transactional
  public LoginResponse loginWithPin(final LoginWithPinRequest request) {
    appLogger.info(LOG, "PIN login attempt for employee=%s, device=%s", request.employeeId(), request.deviceId());
    validateSixDigit(request.pin());

    final PosDevice device = deviceRepository.findByDeviceCode(request.deviceId())
      .orElseThrow(() -> ResourceNotFoundException.device(request.deviceId()));

    final Outlet outlet = outletRepository.findByIdOptional(device.outletId)
      .orElseThrow(() -> ResourceNotFoundException.outlet(device.outletId));

    final Employee employee = employeeRepository.findByIdOptional(request.employeeId())
      .orElseThrow(() -> ResourceNotFoundException.employee(request.employeeId()));

    if (!employee.outletId.equals(device.outletId)) {
      appLogger.logSecurityWarning(LOG, "EMPLOYEE_OUTLET_MISMATCH", "employee=" + employee.id + ", deviceOutlet=" + device.outletId);
      throw AuthorizationException.outletMismatch();
    }

    final EmployeeCredential cred = credentialRepository.findByEmployeeId(employee.id)
      .orElseThrow(() -> AuthenticationException.invalidCredentials("PIN not configured"));

    if (cred.lockedUntil != null && cred.lockedUntil.toInstant().isAfter(Instant.now())) {
      appLogger.logSecurityEvent(LOG, "LOGIN_ATTEMPT_LOCKED_ACCOUNT", "employee=" + employee.id);
      throw AuthenticationException.accountLocked();
    }

    if (!pinHasher.matches(request.pin(), cred.pinHash)) {
      credentialRepository.incrementFailedAttempts(employee.id);
      appLogger.logSecurityEvent(LOG, "INVALID_PIN_ATTEMPT", "employee=" + employee.id);
      throw AuthenticationException.invalidPin();
    }

    credentialRepository.resetFailedAttempts(employee.id);

    final Shift shift = shiftRepository.findActive(device.outletId, employee.id, device.id)
      .orElseGet(() -> shiftRepository.createActive(device.outletId, employee.id, device.id));

    final ShiftSession session = sessionRepository.create(shift.id, device.id);

    final List<String> roles = roleRepository.listRoles(employee.id);

    // Prefer outlet.clientId if set. For legacy data, fallback to outlet.ownerId.
    final String clientId = (outlet.clientId != null && !outlet.clientId.isBlank()) ? outlet.clientId : outlet.ownerId;

    final String accessToken = jwtIssuer.issueAccessToken(employee, device.outletId, clientId, roles, session.id);
    final String refreshToken = jwtIssuer.issueRefreshToken(employee, device.outletId, clientId, session.id);

    audit.record("EMPLOYEE_LOGIN_PIN", device.outletId, "Employee", employee.id, "deviceId=" + device.id);

    return LoginResponse.from(employee, outlet, roles, shift, session, accessToken, refreshToken);
  }

  @Transactional
  public PinOtpRequestResponse requestPinOtp(final PinOtpRequest request) {
    appLogger.info(LOG, "OTP request for email=%s, device=%s", request.email(), request.deviceId());

    // Find employee by email to determine outlet
    final Employee employee = employeeRepository.findByEmail(request.email())
      .orElseThrow(() -> ResourceNotFoundException.employeeByEmail(request.email()));

    final String outletId = employee.outletId;

    final PosDevice device = deviceRepository.findByDeviceCode(request.deviceId())
      .orElseThrow(() -> ResourceNotFoundException.device(request.deviceId()));

    // Ensure device is associated with the employee's outlet
    ensureDeviceOutlet(device, outletId, "DEVICE_OUTLET_MISMATCH_OTP");

    final String otp = otpService.generateOtp(PIN_LENGTH);

    final PinOtpChallenge ch = new PinOtpChallenge();
    ch.id = com.foodgrid.common.util.Ids.uuid();
    ch.employeeId = employee.id;
    ch.outletId = outletId;
    ch.otpHash = pinHasher.hash(otp);
    ch.expiresAt = java.util.Date.from(Instant.now().plus(OTP_TTL));
    ch.createdAt = java.util.Date.from(Instant.now());
    otpRepository.persist(ch);

    otpService.sendOtpEmail(employee.email, otp);

    return new PinOtpRequestResponse("SENT", ch.id, otpService.maskEmail(employee.email));
  }

  @Transactional
  public PinOtpResendResponse resendPinOtp(final PinOtpResendRequest request) {
    appLogger.info(LOG, "OTP resend request for challenge=%s", request.challengeId());

    final PinOtpChallenge ch = otpRepository.findByIdOptional(request.challengeId())
      .orElseThrow(() -> ResourceNotFoundException.challenge(request.challengeId()));

    if (ch.consumedAt != null) {
      throw BusinessException.challengeAlreadyUsed(request.challengeId());
    }
    if (ch.expiresAt.toInstant().isBefore(Instant.now())) {
      throw BusinessException.challengeExpired(request.challengeId());
    }

    final Employee employee = employeeRepository.findByIdOptional(ch.employeeId)
      .orElseThrow(() -> ResourceNotFoundException.employee(ch.employeeId));

    final String otp = otpService.generateOtp(PIN_LENGTH);
    ch.otpHash = pinHasher.hash(otp);
    ch.resendCount = ch.resendCount + 1;
    otpRepository.persist(ch);

    otpService.sendOtpEmail(employee.email, otp);

    return new PinOtpResendResponse("SENT");
  }

  @Transactional
  public LoginResponse verifyPinOtp(final PinOtpVerifyRequest request) {
    appLogger.info(LOG, "OTP verification for challenge=%s, device=%s", request.challengeId(), request.deviceId());
    validateSixDigit(request.otp());

    final PosDevice device = deviceRepository.findByDeviceCode(request.deviceId())
      .orElseThrow(() -> ResourceNotFoundException.device(request.deviceId()));

    final Outlet outlet = outletRepository.findByIdOptional(device.outletId)
      .orElseThrow(() -> ResourceNotFoundException.outlet(device.outletId));

    final PinOtpChallenge ch = otpRepository.findByIdOptional(request.challengeId())
      .orElseThrow(() -> ResourceNotFoundException.challenge(request.challengeId()));

    if (!ch.outletId.equals(device.outletId)) {
      appLogger.logSecurityWarning(LOG, "CHALLENGE_OUTLET_MISMATCH", "challenge=" + ch.id + ", deviceOutlet=" + device.outletId);
      throw AuthorizationException.outletMismatch();
    }

    if (ch.consumedAt != null) {
      throw BusinessException.challengeAlreadyUsed(request.challengeId());
    }
    if (ch.expiresAt.toInstant().isBefore(Instant.now())) {
      throw BusinessException.challengeExpired(request.challengeId());
    }

    if (!pinHasher.matches(request.otp(), ch.otpHash)) {
      appLogger.logSecurityEvent(LOG, "INVALID_OTP_ATTEMPT", "challenge=" + ch.id);
      throw AuthenticationException.invalidOtp();
    }

    ch.consumedAt = java.util.Date.from(Instant.now());
    otpRepository.persist(ch);

    final Employee employee = employeeRepository.findByIdOptional(ch.employeeId)
      .orElseThrow(() -> ResourceNotFoundException.employee(ch.employeeId));

    final Shift shift = shiftRepository.findActive(device.outletId, employee.id, device.id)
      .orElseGet(() -> shiftRepository.createActive(device.outletId, employee.id, device.id));

    final ShiftSession session = sessionRepository.create(shift.id, device.id);

    final List<String> roles = roleRepository.listRoles(employee.id);

    final String clientId = (outlet.clientId != null && !outlet.clientId.isBlank()) ? outlet.clientId : outlet.ownerId;

    final String accessToken = jwtIssuer.issueAccessToken(employee, device.outletId, clientId, roles, session.id);
    final String refreshToken = jwtIssuer.issueRefreshToken(employee, device.outletId, clientId, session.id);

    audit.record("EMPLOYEE_LOGIN_OTP", device.outletId, "Employee", employee.id, "deviceId=" + device.id);

    return LoginResponse.from(employee, outlet, roles, shift, session, accessToken, refreshToken);
  }

  /**
   * Starts a "forgot PIN" flow: emails a one-time code to the employee's address.
   * Unlike pin-otp/request, this is not tied to a device — an employee can request
   * this from any browser, since the point is they may not have access to their
   * usual POS device's login context either.
   */
  @Transactional
  public ForgotPinResponse forgotPin(final ForgotPinRequest request) {
    appLogger.info(LOG, "Forgot-PIN request for email=%s", request.email());

    final Employee employee = employeeRepository.findByEmail(request.email())
      .orElseThrow(() -> {
        appLogger.logSecurityEvent(LOG, "FORGOT_PIN_UNKNOWN_EMAIL", "email=" + request.email());
        return ResourceNotFoundException.employeeByEmail(request.email());
      });

    if (employee.status != Employee.EmployeeStatus.ACTIVE) {
      appLogger.logSecurityEvent(LOG, "FORGOT_PIN_INACTIVE_EMPLOYEE", "employee=" + employee.id);
      throw AuthenticationException.accountLocked();
    }

    final PasswordResetChallenge ch = passwordResetService.requestReset(
      PasswordResetChallenge.ACCOUNT_TYPE_EMPLOYEE, employee.id, employee.email, PIN_CREDENTIAL_LABEL);

    audit.record("EMPLOYEE_PIN_RESET_REQUESTED", employee.outletId, "Employee", employee.id, null);

    return new ForgotPinResponse("SENT", ch.id, otpService.maskEmail(employee.email));
  }

  @Transactional
  public ForgotPinResponse resendForgotPin(final ResendForgotPinRequest request) {
    final PasswordResetChallenge ch = passwordResetService.resend(request.challengeId(), PIN_CREDENTIAL_LABEL);
    return new ForgotPinResponse("SENT", ch.id, otpService.maskEmail(ch.email));
  }

  /**
   * Completes a "forgot PIN" flow: verifies the OTP and sets a brand new PIN,
   * clearing any lockout from prior failed PIN attempts. Does not log the
   * employee in — they log in afterwards with the new PIN as usual.
   */
  @Transactional
  public ResetPinResponse resetPin(final ResetPinRequest request) {
    validateSixDigit(request.newPin());

    final PasswordResetChallenge ch = passwordResetService.verifyAndConsume(
      request.challengeId(), request.otp(), PasswordResetChallenge.ACCOUNT_TYPE_EMPLOYEE);

    final Employee employee = employeeRepository.findByIdOptional(ch.accountId)
      .orElseThrow(() -> ResourceNotFoundException.employee(ch.accountId));

    final EmployeeCredential cred = credentialRepository.findByEmployeeId(employee.id)
      .orElseGet(() -> {
        final EmployeeCredential c = new EmployeeCredential();
        c.employeeId = employee.id;
        return c;
      });

    cred.pinHash = pinHasher.hash(request.newPin());
    cred.failedPinAttempts = 0;
    cred.lockedUntil = null;
    cred.pinUpdatedAt = java.util.Date.from(Instant.now());
    credentialRepository.persist(cred);

    audit.record("EMPLOYEE_PIN_RESET", employee.outletId, "Employee", employee.id, null);
    appLogger.logSecurityEvent(LOG, "EMPLOYEE_PIN_RESET_SUCCESS", "employee=" + employee.id);

    return new ResetPinResponse("SUCCESS");
  }

  private static void validateSixDigit(final String value) {
    if (value == null || value.length() != PIN_LENGTH || !value.chars().allMatch(Character::isDigit)) {
      throw ValidationException.invalidPinFormat();
    }
  }
}
