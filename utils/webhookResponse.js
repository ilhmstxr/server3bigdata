'use strict';

/**
 * utils/webhookResponse.js
 * ------------------------------------------------------------------
 * Helper functions untuk webhook response patterns sesuai dokumentasi n8n.
 * Mendukung JSON (API-to-API) dan HTML (human interaction).
 */

/**
 * Send JSON webhook response (API-to-API communication)
 */
function sendWebhookJson(reply, data, statusCode = 200) {
  return reply.code(statusCode).send({
    status: statusCode < 400 ? 'success' : 'error',
    timestamp: new Date().toISOString(),
    ...data
  });
}

/**
 * Send HTML webhook response (human interaction)
 * Note: n8n akan sandbox HTML di iframe secara default untuk keamanan.
 */
function sendWebhookHtml(reply, { title, message, statusCode = 200 }) {
  const html = `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>${escapeHtml(title)}</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            text-align: center;
            padding: 50px 20px;
            background: #f5f5f5;
        }
        .container {
            max-width: 600px;
            margin: 0 auto;
            background: white;
            padding: 40px;
            border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
        }
        .status {
            font-size: 48px;
            margin-bottom: 20px;
        }
        .success { color: #28a745; }
        .error { color: #dc3545; }
        h1 {
            color: #333;
            font-size: 24px;
            margin-bottom: 16px;
        }
        p {
            color: #666;
            font-size: 16px;
            line-height: 1.5;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="status ${statusCode < 400 ? 'success' : 'error'}">
            ${statusCode < 400 ? '✓' : '✗'}
        </div>
        <h1>${escapeHtml(title)}</h1>
        <p>${escapeHtml(message)}</p>
    </div>
</body>
</html>`;

  return reply
    .code(statusCode)
    .header('Content-Type', 'text/html; charset=utf-8')
    .send(html);
}

/**
 * Escape HTML untuk mencegah XSS
 */
function escapeHtml(unsafe) {
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

module.exports = {
  sendWebhookJson,
  sendWebhookHtml
};
