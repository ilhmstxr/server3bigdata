# =============================================================================
# Nginx site: CORE_MITIGATION_OS
# - Frontend: React SPA (Vite build) -> /var/www/core-mitigation-os/dist
# - Backend : Fastify API Gateway     -> 127.0.0.1:3000
# Terbitkan di /etc/nginx/sites-available/core-mitigation-os, lalu:
#   sudo ln -s /etc/nginx/sites-available/core-mitigation-os \
#              /etc/nginx/sites-enabled/
#   sudo nginx -t && sudo systemctl reload nginx
# =============================================================================

# Kompresi untuk asset teks (JS/CSS/JSON). Hemat bandwidth ~70%.
gzip on;
gzip_vary on;
gzip_min_length 1024;
gzip_proxied any;
gzip_types
    text/plain text/css text/xml application/json
    application/javascript application/xml+rss application/atom+xml
    image/svg+xml;

server {
    listen 3003;
    listen [::]:3003;
    # IP internal LXC + hostname publik (tunnel Cloudflare/proxy LB).
    # `Host` header dari klien bisa salah satu dari ini; keduanya valid.
    server_name 10.2.4.105 server3bigdata.isslab.web.id;

    # Fail-safe untuk payload ESP32 (~1KB). Tolak request raksasa.
    client_max_body_size 64k;

    # -------------------------------------------------------------
    # 1. FRONTEND: React SPA (Vite output ada di ./dist, BUKAN ./build)
    # -------------------------------------------------------------
    root /var/www/core-mitigation-os/dist;
    index index.html;

    # Static asset hashed (Vite menaruh di /assets/*-<hash>.js).
    # Aman di-cache 1 tahun karena nama file berubah tiap build.
    location /assets/ {
        access_log off;
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # index.html WAJIB no-cache. Kalau di-cache, klien akan request
    # file JS lama yang sudah dihapus oleh build berikutnya -> blank screen.
    location = /index.html {
        add_header Cache-Control "no-store, no-cache, must-revalidate";
        try_files $uri =404;
    }

    # SPA fallback: cari file fisik -> direktori -> jatuhkan ke index.html.
    location / {
        try_files $uri $uri/ /index.html;
    }

    # -------------------------------------------------------------
    # 2. BACKEND: Fastify API Gateway
    # Menangkap semua request yang dimulai dengan /api/
    # -------------------------------------------------------------
    location /api/ {
        # Meneruskan traffic ke daemon Fastify.
        # PERHATIAN: Tidak ada garis miring (/) di akhir IP:Port ini.
        # Nginx akan meneruskan URI utuh.
        # Nginx: /api/sensor/ingest --> Fastify: /api/sensor/ingest
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        # Forwarding Headers — Secure-by-Design.
        # Server Fastify sudah `trustProxy: true`, jadi req.ip = ESP32 asli.
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Timeout dinaikkan untuk mitigasi latensi penalaran AI (Gemini via n8n).
        proxy_connect_timeout 60s;
        proxy_read_timeout    120s;
        proxy_send_timeout    60s;
    }

    # Health check langsung ke Fastify (dipakai monitoring / load balancer).
    location = /health {
        proxy_pass http://127.0.0.1:3000/health;
        access_log off;
    }
}
