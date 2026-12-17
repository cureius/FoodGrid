package com.foodgrid.auth.dto;

import jakarta.validation.constraints.NotBlank;

public record ResetPinRequest(
  @NotBlank String challengeId,
  @NotBlank String otp,
  @NotBlank String newPin
) {}
