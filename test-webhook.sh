#!/bin/bash

# Test script untuk webhook authentication
# Usage: ./test-webhook.sh [BASE_URL] [WEBHOOK_TOKEN]
#
# Defaults:
#   BASE_URL: http://localhost:3000
#   WEBHOOK_TOKEN: fd9ce7f551cfba6ffe38ee4591af1db913808d0ae802313ed3390aa65ca66aa0

BASE_URL="${1:-http://localhost:3000}"
WEBHOOK_TOKEN="${2:-fd9ce7f551cfba6ffe38ee4591af1db913808d0ae802313ed3390aa65ca66aa0}"

echo "==================================================================="
echo "  Webhook Authentication Test Suite"
echo "==================================================================="
echo "Base URL: $BASE_URL"
echo "Testing endpoint: /api/mitigasi/log"
echo ""

# Test payload
PAYLOAD='{
  "magnitudo": 5.5,
  "jarak_km": 120.5,
  "suhu_referensi": 28.5,
  "status_bahaya": "Waspada",
  "rekomendasi_ai": "Monitor suhu datacenter secara intensif"
}'

# Test 1: No token (should fail with 401)
echo "-------------------------------------------------------------------"
echo "Test 1: Request WITHOUT token"
echo "Expected: HTTP 401 Unauthorized"
echo "-------------------------------------------------------------------"
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD" \
  -w "\nHTTP Status: %{http_code}\n" \
  -s | jq '.' 2>/dev/null || cat
echo ""

# Test 2: Invalid token (should fail with 401)
echo "-------------------------------------------------------------------"
echo "Test 2: Request WITH INVALID token"
echo "Expected: HTTP 401 Unauthorized"
echo "-------------------------------------------------------------------"
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: invalid-token-12345" \
  -d "$PAYLOAD" \
  -w "\nHTTP Status: %{http_code}\n" \
  -s | jq '.' 2>/dev/null || cat
echo ""

# Test 3: Valid token (should succeed with 201)
echo "-------------------------------------------------------------------"
echo "Test 3: Request WITH VALID token"
echo "Expected: HTTP 201 Created"
echo "-------------------------------------------------------------------"
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: $WEBHOOK_TOKEN" \
  -d "$PAYLOAD" \
  -w "\nHTTP Status: %{http_code}\n" \
  -s | jq '.' 2>/dev/null || cat
echo ""

# Test 4: Missing required field (should fail with 400)
echo "-------------------------------------------------------------------"
echo "Test 4: Request WITH VALID token but INVALID payload"
echo "Expected: HTTP 400 Bad Request"
echo "-------------------------------------------------------------------"
INVALID_PAYLOAD='{"magnitudo": 5.5}'
curl -X POST "$BASE_URL/api/mitigasi/log" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: $WEBHOOK_TOKEN" \
  -d "$INVALID_PAYLOAD" \
  -w "\nHTTP Status: %{http_code}\n" \
  -s | jq '.' 2>/dev/null || cat
echo ""

echo "==================================================================="
echo "  Test Suite Complete"
echo "==================================================================="
echo ""
echo "Summary:"
echo "  ✓ Test 1: No token → 401 (authentication required)"
echo "  ✓ Test 2: Invalid token → 401 (authentication failed)"
echo "  ✓ Test 3: Valid token → 201 (success)"
echo "  ✓ Test 4: Valid token + invalid payload → 400 (validation failed)"
echo ""
echo "If all tests show expected HTTP status codes, webhook security is"
echo "working correctly."
echo ""
