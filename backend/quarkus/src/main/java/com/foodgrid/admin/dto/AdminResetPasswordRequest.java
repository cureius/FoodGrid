package com.foodgrid.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AdminResetPasswordRequest(
  @NotBlank String challengeId,
  @NotBlank String otp,
  @NotBlank @Size(min = 8, max = 128) String newPassword
) {}
