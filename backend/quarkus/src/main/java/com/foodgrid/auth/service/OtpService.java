package com.foodgrid.auth.service;

import io.quarkus.mailer.Mail;
import io.quarkus.mailer.Mailer;
import io.smallrye.mutiny.infrastructure.Infrastructure;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import io.smallrye.mutiny.Uni;
import jakarta.ws.rs.client.ClientBuilder;
import jakarta.ws.rs.client.Entity;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.HashMap;
import java.security.SecureRandom;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

@ApplicationScoped
public class OtpService {
  private static final Logger LOG = Logger.getLogger(OtpService.class);
  private static final SecureRandom RNG = new SecureRandom();

  @Inject
  Mailer mailer;

  @ConfigProperty(name = "app.email.from", defaultValue = "theblueman9900@gmail.com")
  String fromEmail;

  @ConfigProperty(name = "app.email.from-name", defaultValue = "FoodGrid")
  String fromName;

  @ConfigProperty(name = "resend.api.key")
  java.util.Optional<String> resendApiKeyOpt;

  @ConfigProperty(name = "msg91.auth.key")
  java.util.Optional<String> msg91AuthKey;

  @ConfigProperty(name = "msg91.template.id")
  java.util.Optional<String> msg91TemplateId;

  private final ObjectMapper objectMapper = new ObjectMapper();
  private final HttpClient httpClient = HttpClient.newBuilder()
          .connectTimeout(Duration.ofSeconds(30))
          .build();

  public String generateOtp(final int length) {
    final StringBuilder sb = new StringBuilder(length);
    for (int i = 0; i < length; i++) {
      sb.append(RNG.nextInt(10));
    }
    return sb.toString();
  }

  public Uni<Object> sendOtpEmail(final String toEmail, final String otp) {
    return Uni.createFrom().item(() -> {
      try {
        // Use Resend API directly via HTTP
        final String subject = "FoodGrid - Your OTP Code";
        final String htmlContent = buildEmailTemplate(otp);

        // Create request body
        final Map<String, Object> emailRequest = new HashMap<>();
        emailRequest.put("from", fromEmail);
        emailRequest.put("to", toEmail);
        emailRequest.put("subject", subject);
        emailRequest.put("html", htmlContent);

        // Convert to JSON
        final String jsonBody = objectMapper.writeValueAsString(emailRequest);

        // Make HTTP request to Resend API using Java 11 HttpClient
        if (resendApiKeyOpt.map(String::isBlank).orElse(true)) {
          throw new IllegalStateException("RESEND_API_KEY is not configured");
        }
        final HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create("https://api.resend.com/emails"))
                .header("Authorization", "Bearer " + resendApiKeyOpt.get())
                .header("Content-Type", "application/json")
                .timeout(Duration.ofSeconds(30))
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();

        final HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        if (response.statusCode() == 200) {
          // Parse response
          final Map<String, Object> responseBody = objectMapper.readValue(response.body(), Map.class);
          final String responseId = (String) responseBody.get("id");
          LOG.infof("OTP email sent successfully to %s via Resend API. Response ID: %s", maskEmail(toEmail), responseId);
          return null;
        } else {
          LOG.errorf("Failed to send OTP email to %s via Resend API. Status: %d, Error: %s", 
              maskEmail(toEmail), response.statusCode(), response.body());
          // Fallback to SMTP if Resend fails
          return sendOtpEmailViaSmtp(toEmail, otp);
        }
      } catch (final Exception e) {
        LOG.errorf("Failed to send OTP email to %s via Resend API: %s", maskEmail(toEmail), e.getMessage());
        // Fallback to SMTP if Resend fails
        return sendOtpEmailViaSmtp(toEmail, otp);
      }
    }).runSubscriptionOn(Infrastructure.getDefaultWorkerPool())
      .onFailure().invoke(e -> LOG.errorf("Email service error: %s", e.getMessage()));
  }

  public Uni<Object> sendPasswordResetEmail(final String toEmail, final String otp, final String credentialLabel) {
    return Uni.createFrom().item(() -> {
      try {
        final String subject = "FoodGrid - Reset your " + credentialLabel;
        final String htmlContent = buildPasswordResetEmailTemplate(otp, credentialLabel);

        final Map<String, Object> emailRequest = new HashMap<>();
        emailRequest.put("from", fromEmail);
        emailRequest.put("to", toEmail);
        emailRequest.put("subject", subject);
        emailRequest.put("html", htmlContent);

        final String jsonBody = objectMapper.writeValueAsString(emailRequest);

        if (resendApiKeyOpt.map(String::isBlank).orElse(true)) {
          throw new IllegalStateException("RESEND_API_KEY is not configured");
        }
        final HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create("https://api.resend.com/emails"))
                .header("Authorization", "Bearer " + resendApiKeyOpt.get())
                .header("Content-Type", "application/json")
                .timeout(Duration.ofSeconds(30))
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();

        final HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        if (response.statusCode() == 200) {
          final Map<String, Object> responseBody = objectMapper.readValue(response.body(), Map.class);
          final String responseId = (String) responseBody.get("id");
          LOG.infof("Password reset email sent successfully to %s via Resend API. Response ID: %s", maskEmail(toEmail), responseId);
          return null;
        } else {
          LOG.errorf("Failed to send password reset email to %s via Resend API. Status: %d, Error: %s",
              maskEmail(toEmail), response.statusCode(), response.body());
          return sendPasswordResetEmailViaSmtp(toEmail, otp, credentialLabel);
        }
      } catch (final Exception e) {
        LOG.errorf("Failed to send password reset email to %s via Resend API: %s", maskEmail(toEmail), e.getMessage());
        return sendPasswordResetEmailViaSmtp(toEmail, otp, credentialLabel);
      }
    }).runSubscriptionOn(Infrastructure.getDefaultWorkerPool())
      .onFailure().invoke(e -> LOG.errorf("Password reset email service error: %s", e.getMessage()));
  }

  private Object sendPasswordResetEmailViaSmtp(final String toEmail, final String otp, final String credentialLabel) {
    try {
      final String subject = "FoodGrid - Reset your " + credentialLabel;
      final String htmlContent = buildPasswordResetEmailTemplate(otp, credentialLabel);

      final Mail mail = Mail.withHtml(toEmail, subject, htmlContent)
              .setFrom(fromEmail);

      mailer.send(mail);
      LOG.infof("Password reset email sent successfully to %s via SMTP fallback", maskEmail(toEmail));
      return null;
    } catch (final Exception e) {
      LOG.errorf("Failed to send password reset email to %s via SMTP fallback: %s", maskEmail(toEmail), e.getMessage());
      throw new RuntimeException("Email service unavailable", e);
    }
  }

  private String buildPasswordResetEmailTemplate(final String otp, final String credentialLabel) {
    return """
      <!DOCTYPE html>
      <html>
      <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>FoodGrid Password Reset</title>
          <style>
              body {
                  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                  line-height: 1.6;
                  color: #333;
                  max-width: 600px;
                  margin: 0 auto;
                  padding: 20px;
                  background-color: #f4f4f4;
              }
              .container {
                  background-color: white;
                  padding: 30px;
                  border-radius: 10px;
                  box-shadow: 0 2px 10px rgba(0,0,0,0.1);
              }
              .header {
                  text-align: center;
                  margin-bottom: 30px;
              }
              .logo {
                  font-size: 28px;
                  font-weight: bold;
                  color: #2c3e50;
                  margin-bottom: 10px;
              }
              .otp-box {
                  /* Note the DOUBLE %% below to escape them for Java Formatter */
                  background: linear-gradient(135deg, #667eea 0%%, #764ba2 100%%);
                  color: white;
                  font-size: 32px;
                  font-weight: bold;
                  text-align: center;
                  padding: 20px;
                  border-radius: 8px;
                  margin: 20px 0;
                  letter-spacing: 5px;
                  text-shadow: 0 2px 4px rgba(0,0,0,0.3);
              }
              .instructions {
                  text-align: center;
                  margin: 20px 0;
                  font-size: 16px;
              }
              .footer {
                  text-align: center;
                  margin-top: 30px;
                  font-size: 12px;
                  color: #666;
              }
              .security-note {
                  background-color: #fff3cd;
                  border: 1px solid #ffeaa7;
                  color: #856404;
                  padding: 15px;
                  border-radius: 5px;
                  margin: 20px 0;
              }
          </style>
      </head>
      <body>
          <div class="container">
              <div class="header">
                  <div class="logo">🍔 FoodGrid</div>
                  <h2>Reset your %s</h2>
              </div>

              <div class="instructions">
                  <p>Use this code to confirm it's you and set a new %s:</p>
              </div>

              <div class="otp-box">
                  %s
              </div>

              <div class="instructions">
                  <p><strong>This code will expire in 10 minutes.</strong></p>
                  <p>Enter it in the app along with your new %s.</p>
              </div>

              <div class="security-note">
                  <strong>🔒 Security Notice:</strong> If you didn't request this, you can safely
                  ignore this email — your %s will not change.
              </div>

              <div class="footer">
                  <p>&copy; 2024 FoodGrid. All rights reserved.</p>
              </div>
          </div>
      </body>
      </html>
      """.formatted(credentialLabel, credentialLabel, otp, credentialLabel, credentialLabel);
  }

  private Object sendOtpEmailViaSmtp(final String toEmail, final String otp) {
    try {
      final String subject = "FoodGrid - Your OTP Code";
      final String htmlContent = buildEmailTemplate(otp);

      final Mail mail = Mail.withHtml(toEmail, subject, htmlContent)
              .setFrom(fromEmail);
      
      // Use non-blocking send with proper error handling
      mailer.send(mail);
      LOG.infof("OTP email sent successfully to %s via SMTP fallback", maskEmail(toEmail));
      return null;
    } catch (final Exception e) {
      LOG.errorf("Failed to send OTP email to %s via SMTP fallback: %s", maskEmail(toEmail), e.getMessage());
      throw new RuntimeException("Email service unavailable", e);
    }
  }

  private String buildEmailTemplate(final String otp) {
    return """
      <!DOCTYPE html>
      <html>
      <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>FoodGrid OTP</title>
          <style>
              body {
                  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                  line-height: 1.6;
                  color: #333;
                  max-width: 600px;
                  margin: 0 auto;
                  padding: 20px;
                  background-color: #f4f4f4;
              }
              .container {
                  background-color: white;
                  padding: 30px;
                  border-radius: 10px;
                  box-shadow: 0 2px 10px rgba(0,0,0,0.1);
              }
              .header {
                  text-align: center;
                  margin-bottom: 30px;
              }
              .logo {
                  font-size: 28px;
                  font-weight: bold;
                  color: #2c3e50;
                  margin-bottom: 10px;
              }
              .otp-box {
                  /* Note the DOUBLE %% below to escape them for Java Formatter */
                  background: linear-gradient(135deg, #667eea 0%%, #764ba2 100%%);
                  color: white;
                  font-size: 32px;
                  font-weight: bold;
                  text-align: center;
                  padding: 20px;
                  border-radius: 8px;
                  margin: 20px 0;
                  letter-spacing: 5px;
                  text-shadow: 0 2px 4px rgba(0,0,0,0.3);
              }
              .instructions {
                  text-align: center;
                  margin: 20px 0;
                  font-size: 16px;
              }
              .footer {
                  text-align: center;
                  margin-top: 30px;
                  font-size: 12px;
                  color: #666;
              }
              .security-note {
                  background-color: #fff3cd;
                  border: 1px solid #ffeaa7;
                  color: #856404;
                  padding: 15px;
                  border-radius: 5px;
                  margin: 20px 0;
              }
          </style>
      </head>
      <body>
          <div class="container">
              <div class="header">
                  <div class="logo">🍔 FoodGrid</div>
                  <h2>Verify Your Account</h2>
              </div>
              
              <div class="instructions">
                  <p>Your One-Time Password (OTP) is:</p>
              </div>
              
              <div class="otp-box">
                  %s
              </div>
              
              <div class="instructions">
                  <p><strong>This OTP will expire in 5 minutes.</strong></p>
                  <p>Please enter this code in the application to complete your authentication.</p>
              </div>
              
              <div class="security-note">
                  <strong>🔒 Security Notice:</strong> Never share this OTP with anyone. 
                  FoodGrid employees will never ask for your OTP.
              </div>
              
              <div class="footer">
                  <p>If you didn't request this OTP, please ignore this email.</p>
                  <p>&copy; 2024 FoodGrid. All rights reserved.</p>
              </div>
          </div>
      </body>
      </html>
      """.formatted(otp);
  }

  public void sendOtpSms(final String mobileNumber, final String otp) {
    if (msg91AuthKey.isEmpty() || msg91AuthKey.get().isBlank()
        || msg91TemplateId.isEmpty() || msg91TemplateId.get().isBlank()) {
      // No MSG91 credentials configured yet: fall back to logging, same as
      // before, so local dev keeps working without a real SMS account.
      LOG.infof("Sending OTP SMS to %s: %s", mobileNumber, otp);
      return;
    }

    try {
      final String url = "https://control.msg91.com/api/v5/otp"
          + "?template_id=" + msg91TemplateId.get()
          + "&mobile=91" + mobileNumber
          + "&authkey=" + msg91AuthKey.get()
          + "&otp=" + otp;

      final HttpRequest request = HttpRequest.newBuilder()
          .uri(URI.create(url))
          .timeout(Duration.ofSeconds(15))
          .POST(HttpRequest.BodyPublishers.noBody())
          .build();

      final HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

      if (response.statusCode() == 200) {
        LOG.infof("OTP SMS sent to %s via MSG91", mobileNumber);
      } else {
        LOG.errorf("Failed to send OTP SMS to %s via MSG91. Status: %d, Body: %s",
            mobileNumber, response.statusCode(), response.body());
      }
    } catch (final Exception e) {
      LOG.errorf(e, "Error sending OTP SMS to %s via MSG91", mobileNumber);
    }
  }

  public String maskEmail(final String email) {
    final int at = email.indexOf('@');
    if (at <= 1) return "***";
    final String local = email.substring(0, at);
    final String domain = email.substring(at);
    final String first = local.substring(0, 1);
    final String last = local.substring(local.length() - 1);
    return first + "*****" + last + domain;
  }
}
