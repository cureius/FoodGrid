package com.foodgrid.admin.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

public record AdminForgotPasswordRequest(
  @NotBlank @Email String email
) {}
