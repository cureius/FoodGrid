package com.foodgrid.auth.dto;

import jakarta.validation.constraints.NotBlank;

public record ResendForgotPinRequest(
  @NotBlank String challengeId
) {}
