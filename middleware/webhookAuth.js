'use strict';

/**
 * middleware/webhookAuth.js
 * ------------------------------------------------------------------
 * Webhook authentication middleware untuk Fastify.
 * Memvalidasi header X-Webhook-Token terhadap WEBHOOK_SECRET dari .env
 *
 * Usage:
 *   fastify.post('/webhook/endpoint', {
 *     preHandler: webhookAuth
 *   }, handler);
 */

function createWebhookAuthMiddleware(options = {}) {
  const {
    headerName = 'x-webhook-token',
    secretEnvVar = 'WEBHOOK_SECRET',
    errorMessage = 'Unauthorized: Invalid or missing webhook token'
  } = options;

  return async function webhookAuth(request, reply) {
    const token = request.headers[headerName];
    const expectedToken = process.env[secretEnvVar];

    // Fail-fast: Jika secret tidak dikonfigurasi, tolak semua request
    if (!expectedToken || expectedToken.trim() === '') {
      request.log.error(
        `Webhook auth failed: ${secretEnvVar} not configured in environment`
      );
      return reply.code(500).send({
        status: 'error',
        message: 'Webhook authentication not configured'
      });
    }

    // Validasi token
    if (!token || token !== expectedToken) {
      request.log.warn(
        {
          ip: request.ip,
          path: request.url,
          tokenProvided: !!token
        },
        'Webhook authentication failed'
      );
      return reply.code(401).send({
        status: 'error',
        message: errorMessage
      });
    }

    // Token valid, lanjutkan ke handler
    request.log.debug('Webhook authentication successful');
  };
}

/**
 * Validate webhook payload structure
 * Digunakan sebagai additional layer setelah Fastify schema validation
 */
function createPayloadValidator(requiredFields = []) {
  return async function validatePayload(request, reply) {
    const body = request.body || {};

    for (const field of requiredFields) {
      if (!(field in body) || body[field] === null || body[field] === undefined) {
        request.log.warn({ field, body }, 'Webhook payload validation failed');
        return reply.code(400).send({
          status: 'error',
          message: `Missing required field: ${field}`
        });
      }
    }
  };
}

module.exports = {
  createWebhookAuthMiddleware,
  createPayloadValidator
};
