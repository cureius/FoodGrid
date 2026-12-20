package com.foodgrid.support.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.foodgrid.support.model.SupportTicket;
import io.smallrye.mutiny.infrastructure.Infrastructure;
import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Best-effort email notifications for the support desk (through Resend, like the OTP mails).
 * Sending never blocks or fails the request that triggered it: problems are only logged, and the in-app
 * unread markers are the source of truth.
 */
@ApplicationScoped
public class SupportNotifier {
  private static final Logger LOG = Logger.getLogger(SupportNotifier.class);

  @ConfigProperty(name = "resend.api.key")
  Optional<String> resendApiKey;

  @ConfigProperty(name = "app.email.from", defaultValue = "theblueman9900@gmail.com")
  String fromEmail;

  /** Where the platform team gets "new ticket" / "customer replied" mails. Blank = no email to the team (inbox only). */
  @ConfigProperty(name = "app.support.notify-email")
  Optional<String> teamEmail;

  @ConfigProperty(name = "app.support.portal-url", defaultValue = "http://localhost:3001")
  String portalUrl;

  private final ObjectMapper mapper = new ObjectMapper();
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();

  // ---- events ----

  public void newTicket(final SupportTicket t, final String tenantName) {
    toTeam("[Support] New ticket #" + t.ticketNo + ": " + t.subject,
      "<p><b>" + esc(t.requesterName) + "</b> (" + esc(tenantName) + ") opened a ticket.</p>"
        + "<p><b>Priority:</b> " + t.priority + " &middot; <b>Category:</b> " + t.category + "</p>"
        + "<blockquote>" + nl(esc(t.description)) + "</blockquote>"
        + link("Open in the support inbox", portalUrl + "/tenant-admin/support?ticket=" + t.id));
  }

  public void customerReplied(final SupportTicket t, final String authorName, final String body) {
    toTeam("[Support] Reply on #" + t.ticketNo + ": " + t.subject,
      "<p><b>" + esc(authorName) + "</b> replied:</p><blockquote>" + nl(esc(body)) + "</blockquote>"
        + link("Open in the support inbox", portalUrl + "/tenant-admin/support?ticket=" + t.id));
  }

  public void supportReplied(final SupportTicket t, final String body) {
    toRequester(t, "Update on your ticket #" + t.ticketNo,
      "<p>The FoodGrid support team replied to <b>" + esc(t.subject) + "</b>:</p><blockquote>" + nl(esc(body)) + "</blockquote>"
        + link("View the conversation", customerLink(t)));
  }

  public void statusChanged(final SupportTicket t, final String label) {
    toRequester(t, "Ticket #" + t.ticketNo + " is now " + label,
      "<p>Your ticket <b>" + esc(t.subject) + "</b> is now <b>" + esc(label) + "</b>.</p>"
        + (t.status == SupportTicket.Status.RESOLVED ? "<p>If this did not fix your problem, open the ticket and reply to reopen it.</p>" : "")
        + link("View the ticket", customerLink(t)));
  }

  // ---- plumbing ----

  private String customerLink(final SupportTicket t) {
    return portalUrl + ("CLIENT_ADMIN".equals(t.requesterType) ? "/client-admin/support" : "/support") + "?ticket=" + t.id;
  }

  private void toTeam(final String subject, final String html) {
    teamEmail.filter(s -> !s.isBlank()).ifPresent(to -> send(to, subject, html));
  }

  private void toRequester(final SupportTicket t, final String subject, final String html) {
    if (t.requesterEmail != null && !t.requesterEmail.isBlank()) send(t.requesterEmail, subject, html);
  }

  private void send(final String to, final String subject, final String htmlBody) {
    final String key = resendApiKey.orElse("");
    if (key.isBlank()) {
      LOG.debugf("Support email skipped (no email provider configured): %s", subject);
      return;
    }
    Infrastructure.getDefaultWorkerPool().execute(() -> {
      try {
        final Map<String, Object> body = new HashMap<>();
        body.put("from", fromEmail);
        body.put("to", to);
        body.put("subject", subject);
        body.put("html", "<div style=\"font-family:system-ui,sans-serif;font-size:14px;color:#111\">" + htmlBody
          + "<p style=\"color:#888;font-size:12px\">FoodGrid Support</p></div>");
        final HttpRequest req = HttpRequest.newBuilder()
          .uri(URI.create("https://api.resend.com/emails"))
          .header("Authorization", "Bearer " + key)
          .header("Content-Type", "application/json")
          .timeout(Duration.ofSeconds(20))
          .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
          .build();
        final HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() / 100 != 2) LOG.warnf("Support email not sent (HTTP %d): %s", res.statusCode(), subject);
      } catch (final Exception e) {
        LOG.warnf("Support email failed: %s", e.getMessage());
      }
    });
  }

  private static String link(final String label, final String url) {
    return "<p><a href=\"" + esc(url) + "\" style=\"background:#6d4aff;color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none\">" + esc(label) + "</a></p>";
  }

  private static String nl(final String s) { return s.replace("\n", "<br>"); }

  private static String esc(final String s) {
    return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
  }
}
