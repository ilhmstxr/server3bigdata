# Implementation Plan: Webhook Security Pattern untuk server3

**Tanggal**: 2026-06-02  
**Status**: DRAFT - Menunggu Approval  
**Referensi**: `dokumentasi-webhook-n8n.md`

---

## Executive Summary

Implementasi saat ini di `server3` **TIDAK SESUAI** dengan standar keamanan webhook yang didokumentasikan dalam `dokumentasi-webhook-n8n.md`. Endpoint `/api/mitigasi/log` yang menerima callback dari n8n saat ini:

- ❌ **Tidak memiliki autentikasi** (vulnerable terhadap unauthorized access)
- ❌ **Tidak memiliki validation layer** sebelum processing
- ❌ **Tidak mengikuti webhook response pattern** yang secure

**Risiko Keamanan**: Endpoint dapat dipanggil oleh siapa saja tanpa autentikasi, memungkinkan:
- Data poisoning (injeksi data palsu ke audit trail)
- Resource exhaustion (spam requests)
- Information disclosure (probing endpoint behavior)

**Solusi**: Implementasi webhook security pattern sesuai dokumentasi dengan authentication layer, validation layer, dan proper response handling.

---

## Gap Analysis Summary

| Komponen | Dokumentasi Requirement | Current State | Gap |
|----------|------------------------|---------------|-----|
| **Authentication** | Header Auth (X-Webhook-Token) | None | ❌ CRITICAL |
| **Validation Layer** | Auth check before processing | Direct processing | ❌ CRITICAL |
| **Response Pattern** | Webhook-specific (JSON/HTML) | Standard JSON | ⚠️ MEDIUM |
| **Error Handling** | 401 on auth failure | No auth to fail | ❌ CRITICAL |
| **Security** | Fail-fast, never process raw | Direct processing | ❌ CRITICAL |

---

## Implementation Plan

### Phase 1: Authentication Middleware (CRITICAL - Priority 1)

**Tujuan**: Implementasi Header Auth dengan X-Webhook-Token untuk melindungi webhook endpoints.

#### 1.1. Create Authentication Middleware

**File Baru**: `server3/middleware/webhookAuth.js`

```javascript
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

module.exports = { createWebhookAuthMiddleware };
```

#### 1.2. Update Environment Configuration

**File**: `server3/.env.example`

**Tambahkan**:
```bash
# ===== Webhook Security =====
# Token autentikasi untuk webhook callbacks dari n8n.
# Generate dengan: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# WAJIB diisi di production. Jika kosong, semua webhook request akan ditolak (500).
WEBHOOK_SECRET=

# (Legacy) Token untuk endpoint /api/mitigasi/log
# DEPRECATED: Gunakan WEBHOOK_SECRET untuk semua webhook endpoints.
# Field ini akan dihapus di versi mendatang.
MITIGATION_CALLBACK_TOKEN=
```

**Instruksi untuk user**:
```bash
# Generate secure token (64 characters hex)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

#### 1.3. Update Routes dengan Authentication

**File**: `server3/routes/api.js`

**Modifikasi**:
```javascript
'use strict';

const {
  ingestThermalData,
  fetchLatestMetrics,
} = require('../controllers/sensorLog');
const { logAiMitigation } = require('../controllers/mitigationLog');
const {
  buildOverviewHandler,
  thermalTrend,
  auditTrail,
} = require('../controllers/dashboard');
const { createWebhookAuthMiddleware } = require('../middleware/webhookAuth');

async function apiRoutes(fastify, _opts) {
  // Create webhook auth middleware instance
  const webhookAuth = createWebhookAuthMiddleware({
    headerName: 'x-webhook-token',
    secretEnvVar: 'WEBHOOK_SECRET'
  });

  // A. Ingestion dari ESP32 (no auth - internal network)
  fastify.post('/api/sensor/ingest', {
    schema: { /* existing schema */ },
    handler: ingestThermalData,
  });

  // B. Fetch latest untuk n8n (no auth - read-only)
  fastify.get('/api/sensor/latest', fetchLatestMetrics);

  // C. Audit trail keputusan AI (PROTECTED - webhook auth required)
  fastify.post('/api/mitigasi/log', {
    preHandler: webhookAuth,  // <-- ADD THIS
    schema: { /* existing schema */ },
    handler: logAiMitigation,
  });

  // D. Dashboard endpoints (no auth - internal network)
  const getIngestor = () => fastify.bmkgIngestor || null;
  fastify.get('/api/dashboard/overview', buildOverviewHandler(getIngestor));
  fastify.get('/api/dashboard/thermal-trend', thermalTrend);
  fastify.get('/api/dashboard/audit', auditTrail);

  // Health probe
  fastify.get('/health', async () => ({ status: 'ok', service: 'datacenter-api' }));
}

module.exports = apiRoutes;
```

---

### Phase 2: Webhook Response Pattern (MEDIUM - Priority 2)

**Tujuan**: Implementasi response pattern yang sesuai dengan dokumentasi n8n webhook.

#### 2.1. Create Webhook Response Helper

**File Baru**: `server3/utils/webhookResponse.js`

```javascript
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
```

#### 2.2. Update Controller untuk Webhook Response

**File**: `server3/controllers/mitigationLog.js`

**Modifikasi** (optional - untuk consistency):
```javascript
const { sendWebhookJson } = require('../utils/webhookResponse');

async function logAiMitigation(request, reply) {
  try {
    // ... existing validation and insert logic ...

    // Use webhook response pattern
    return sendWebhookJson(reply, {
      message: 'AI mitigation decision logged successfully',
      data: {
        insert_id: result.insertId,
        logged_at: new Date().toISOString()
      }
    }, 201);
  } catch (error) {
    request.log.error({ err: error }, 'logAiMitigation failed');
    const code = error.statusCode || 500;
    
    return sendWebhookJson(reply, {
      message: code === 500 ? 'Audit trail failure' : error.message
    }, code);
  }
}
```

---

### Phase 3: Security Hardening (HIGH - Priority 1)

#### 3.1. Add Request Validation Layer

**File**: `server3/middleware/webhookAuth.js` (extend)

**Tambahkan**:
```javascript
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
```

#### 3.2. Add Rate Limiting (Optional but Recommended)

**File Baru**: `server3/middleware/rateLimiter.js`

```javascript
'use strict';

/**
 * Simple in-memory rate limiter untuk webhook endpoints
 * Production: Gunakan Redis-based rate limiter
 */
const requestCounts = new Map();

function createRateLimiter(options = {}) {
  const {
    windowMs = 60000, // 1 minute
    maxRequests = 100,
    keyGenerator = (request) => request.ip
  } = options;

  // Cleanup old entries every minute
  setInterval(() => {
    const now = Date.now();
    for (const [key, data] of requestCounts.entries()) {
      if (now - data.resetTime > windowMs) {
        requestCounts.delete(key);
      }
    }
  }, windowMs);

  return async function rateLimiter(request, reply) {
    const key = keyGenerator(request);
    const now = Date.now();
    
    let data = requestCounts.get(key);
    
    if (!data || now - data.resetTime > windowMs) {
      data = { count: 0, resetTime: now };
      requestCounts.set(key, data);
    }
    
    data.count++;
    
    if (data.count > maxRequests) {
      request.log.warn({ key, count: data.count }, 'Rate limit exceeded');
      return reply.code(429).send({
        status: 'error',
        message: 'Too many requests, please try again later'
      });
    }
  };
}

module.exports = { createRateLimiter };
```

---

### Phase 4: Testing & Documentation (MEDIUM - Priority 3)

#### 4.1. Create Test Script

**File Baru**: `server3/test-webhook.sh`

```bash
#!/bin/bash

# Test script untuk webhook authentication
# Usage: ./test-webhook.sh

BASE_URL="http://localhost:3000"
WEBHOOK_TOKEN="your-secret-token-here"

echo "=== Testing Webhook Authentication ==="
echo ""

# Test 1: No token (should fail with 401)
echo "Test 1: Request without token (expect 401)"
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -d '{
    "magnitudo": 5.5,
    "jarak_km": 120.5,
    "suhu_referensi": 28.5,
    "status_bahaya": "Waspada",
    "rekomendasi_ai": "Monitor suhu datacenter"
  }' \
  -w "\nHTTP Status: %{http_code}\n\n"

# Test 2: Invalid token (should fail with 401)
echo "Test 2: Request with invalid token (expect 401)"
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: invalid-token" \
  -d '{
    "magnitudo": 5.5,
    "jarak_km": 120.5,
    "suhu_referensi": 28.5,
    "status_bahaya": "Waspada",
    "rekomendasi_ai": "Monitor suhu datacenter"
  }' \
  -w "\nHTTP Status: %{http_code}\n\n"

# Test 3: Valid token (should succeed with 201)
echo "Test 3: Request with valid token (expect 201)"
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: $WEBHOOK_TOKEN" \
  -d '{
    "magnitudo": 5.5,
    "jarak_km": 120.5,
    "suhu_referensi": 28.5,
    "status_bahaya": "Waspada",
    "rekomendasi_ai": "Monitor suhu datacenter"
  }' \
  -w "\nHTTP Status: %{http_code}\n\n"

echo "=== Tests Complete ==="
```

#### 4.2. Update API Documentation

**File**: `server3/api.md`

**Tambahkan section**:
```markdown
## E. Webhook Security

### Authentication

Semua webhook endpoints (endpoints yang menerima callback dari sistem eksternal seperti n8n) WAJIB menggunakan Header Authentication.

**Header Required**:
```
X-Webhook-Token: <WEBHOOK_SECRET dari .env>
```

**Failure Responses**:
- `401 Unauthorized`: Token tidak valid atau tidak disertakan
- `500 Internal Server Error`: WEBHOOK_SECRET tidak dikonfigurasi di server

### Endpoint yang Dilindungi

| Endpoint | Method | Auth Required | Purpose |
|----------|--------|---------------|---------|
| `/api/mitigasi/log` | POST | ✅ Yes | Callback dari n8n untuk audit trail AI |

### Konfigurasi n8n

Di n8n workflow, tambahkan header authentication di node HTTP Request:

1. Buka node "Callback ke Server"
2. Tab "Headers"
3. Tambahkan:
   - Name: `X-Webhook-Token`
   - Value: `={{$env.WEBHOOK_SECRET}}` (atau hardcode token dari .env server)

### Generate Token

```bash
# Generate secure 64-character hex token
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Simpan token di:
- Server: `server3/.env` → `WEBHOOK_SECRET=<token>`
- n8n: Environment variable atau hardcode di workflow
```

---

## Implementation Checklist

### Phase 1: Authentication (CRITICAL)
- [ ] Create `middleware/webhookAuth.js`
- [ ] Update `.env.example` dengan `WEBHOOK_SECRET`
- [ ] Generate token untuk development: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- [ ] Update `routes/api.js` - tambahkan `preHandler: webhookAuth` ke `/api/mitigasi/log`
- [ ] Test: Request tanpa token harus return 401
- [ ] Test: Request dengan token valid harus return 201

### Phase 2: Response Pattern (MEDIUM)
- [ ] Create `utils/webhookResponse.js`
- [ ] Update `controllers/mitigationLog.js` untuk gunakan `sendWebhookJson`
- [ ] Test: Response format sesuai webhook pattern

### Phase 3: Security Hardening (HIGH)
- [ ] Add `createPayloadValidator` ke middleware
- [ ] (Optional) Create `middleware/rateLimiter.js`
- [ ] (Optional) Add rate limiting ke webhook endpoints
- [ ] Test: Rate limiting works (jika diimplementasi)

### Phase 4: Documentation & Testing (MEDIUM)
- [ ] Create `test-webhook.sh`
- [ ] Update `api.md` dengan section Webhook Security
- [ ] Test semua scenarios dengan test script
- [ ] Update n8n workflow dengan header authentication

---

## Rollout Strategy

### Development Environment
1. Implementasi Phase 1 (Authentication)
2. Generate development token
3. Update n8n development workflow
4. Test end-to-end

### Production Environment
1. Generate production token (berbeda dari development)
2. Set `WEBHOOK_SECRET` di production `.env`
3. Update n8n production workflow
4. Deploy server3 dengan authentication
5. Monitor logs untuk authentication failures

### Backward Compatibility
⚠️ **BREAKING CHANGE**: Setelah implementasi, semua request ke `/api/mitigasi/log` tanpa header `X-Webhook-Token` akan ditolak dengan 401.

**Migration Path**:
1. Deploy server dengan authentication
2. Update n8n workflow dengan token
3. Test callback dari n8n
4. Monitor logs untuk 401 errors (indikasi workflow belum update)

---

## Security Considerations

### Token Management
- ✅ **DO**: Generate token dengan `crypto.randomBytes(32)`
- ✅ **DO**: Gunakan token berbeda untuk dev/staging/production
- ✅ **DO**: Rotate token secara periodik (setiap 90 hari)
- ❌ **DON'T**: Commit token ke git
- ❌ **DON'T**: Share token via chat/email (gunakan secret manager)
- ❌ **DON'T**: Gunakan token yang mudah ditebak

### Monitoring
- Log semua authentication failures dengan IP address
- Alert jika ada spike dalam 401 responses (possible attack)
- Monitor rate limiting hits

### Future Enhancements
- [ ] Implement token rotation mechanism
- [ ] Add webhook signature verification (HMAC)
- [ ] Implement Redis-based rate limiting untuk multi-instance deployment
- [ ] Add webhook request logging untuk audit trail

---

## Estimated Effort

| Phase | Effort | Priority |
|-------|--------|----------|
| Phase 1: Authentication | 2-3 hours | CRITICAL |
| Phase 2: Response Pattern | 1-2 hours | MEDIUM |
| Phase 3: Security Hardening | 2-3 hours | HIGH |
| Phase 4: Documentation & Testing | 1-2 hours | MEDIUM |
| **Total** | **6-10 hours** | - |

---

## Approval Required

**Implementasi ini memerlukan approval karena**:
- Breaking change (existing n8n workflow akan gagal tanpa token)
- Memerlukan koordinasi dengan n8n workflow update
- Production deployment memerlukan downtime koordinasi

**Next Steps**:
1. Review implementation plan ini
2. Approve/reject atau request changes
3. Jika approved, mulai implementasi Phase 1
4. Koordinasi dengan tim n8n untuk workflow update

---

**Status**: ⏸️ WAITING FOR APPROVAL  
**Created**: 2026-06-02  
**Author**: Claude (Systematic Debugging Analysis)
