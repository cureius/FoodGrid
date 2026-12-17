package com.foodgrid.admin.dto;

import jakarta.validation.constraints.NotBlank;

public record AdminResendPasswordResetRequest(
  @NotBlank String challengeId
) {}
