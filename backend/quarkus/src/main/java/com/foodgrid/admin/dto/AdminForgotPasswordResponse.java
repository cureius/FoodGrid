package com.foodgrid.admin.dto;

public record AdminForgotPasswordResponse(
  String status,
  String challengeId,
  String maskedEmail
) {}
