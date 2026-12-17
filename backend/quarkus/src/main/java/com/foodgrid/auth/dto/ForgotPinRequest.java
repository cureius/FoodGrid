package com.foodgrid.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

public record ForgotPinRequest(
  @NotBlank @Email String email
) {}
