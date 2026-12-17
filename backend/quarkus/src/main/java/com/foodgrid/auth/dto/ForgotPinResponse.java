package com.foodgrid.auth.dto;

public record ForgotPinResponse(
  String status,
  String challengeId,
  String maskedEmail
) {}
