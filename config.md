# Konfigurasi Nginx untuk Fastify API (`datacenter-api`)

Dokumen ini menjelaskan cara menulis berkas `sites-available` Nginx untuk
peladen Fastify pada folder `server3/`. Berbeda dengan aplikasi React
(yang melayani **static build**), Fastify adalah **proses Node.js** yang
mendengarkan di TCP port internal — Nginx bertindak sebagai
**reverse proxy** ke port tersebut.

---

## 1. Perbedaan Mendasar dengan Konfigurasi React

| Aspek | React SPA | Fastify API |
|---|---|---|
| Sumber respons | File statis hasil `npm run build` | Proses Node.js yang hidup terus-menerus |
| Direktif inti Nginx | `root` + `try_files` | `proxy_pass` ke `http://127.0.0.1:<port>` |
| Cara menjalankan | Cukup di-build sekali | Harus dijaga hidup oleh process manager (systemd / pm2) |
| Fallback URL | `/index.html` (untuk React Router) | Tidak ada — semua request diteruskan ke upstream |

> Karena Fastify-lah yang membuka port (default `3000` di `.env`), Nginx
> hanya **meneruskan** TCP request, **tidak** membaca file dari disk.

---

## 2. Berkas `sites-available/server3bigdata`

Lokasi konvensional di Ubuntu/Debian: `/etc/nginx/sites-available/server3bigdata`.

```nginx
# ============================================================================
# Upstream: proses Fastify yang dijalankan oleh systemd/pm2 di port 3000
# ============================================================================
upstream datacenter_api {
    server 127.0.0.1:3000;
    keepalive 32;          # reuse koneksi TCP, hemat handshake (Edge-IoT)
}

# ============================================================================
# Rate limiting zona — selaras dengan §1 spec (mencegah DDoS internal).
# 20 r/s dengan burst 40 sudah cukup untuk satu armada ESP32.
# ============================================================================
limit_req_zone $binary_remote_addr zone=api_rl:10m rate=20r/s;

server {
    listen 3003;
    listen [::]:3003;
    server_name 10.2.4.105;

    # Payload IoT kecil (~1 KB / window). Batasi agresif agar tidak abuse.
    client_max_body_size 64k;
    client_body_timeout  10s;
    send_timeout         10s;

    # Header keamanan dasar
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options        "DENY"    always;
    add_header Referrer-Policy        "no-referrer" always;

    # Logging khusus agar mudah di-debug terpisah dari React app
    access_log /var/log/nginx/server3bigdata.access.log;
    error_log  /var/log/nginx/server3bigdata.error.log warn;

    # ------------------------------------------------------------------------
    # Health probe — tidak di-rate-limit agar monitor tidak tertahan
    # ------------------------------------------------------------------------
    location = /health {
        proxy_pass         http://datacenter_api;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        access_log off;
    }

    # ------------------------------------------------------------------------
    # Seluruh endpoint API: /api/sensor/ingest, /api/sensor/latest,
    # /api/mitigasi/log
    # ------------------------------------------------------------------------
    location /api/ {
        limit_req zone=api_rl burst=40 nodelay;

        proxy_pass         http://datacenter_api;
        proxy_http_version 1.1;

        # Header wajib agar Fastify (trustProxy=true) bisa membaca IP asli
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_set_header   Connection        "";   # aktifkan keepalive upstream

        # Timeout: cukup agresif karena query terbungkus index B-Tree (O(1))
        proxy_connect_timeout 5s;
        proxy_send_timeout    10s;
        proxy_read_timeout    10s;

        # Jangan buffer body kecil JSON — kurangi latensi
        proxy_buffering off;
        proxy_request_buffering off;
    }

    # ------------------------------------------------------------------------
    # Tolak akses ke path lain (Fastify hanya punya /api/* dan /health).
    # Ini menutup permukaan serangan & memberi 404 cepat tanpa hit upstream.
    # ------------------------------------------------------------------------
    location / {
        return 404;
    }
}
```

---

## 3. Mengaktifkan Konfigurasi

Nginx memisahkan **definisi** (`sites-available/`) dari **aktivasi**
(`sites-enabled/`). Pola kerjanya:

| Direktori | Fungsi | Cara mengisi |
|---|---|---|
| `/etc/nginx/sites-available/` | Tempat menyimpan **berkas konfigurasi mentah**. Boleh berisi banyak berkas, aktif maupun tidak. | Tulis langsung berkas teks (mis. via `nano`). |
| `/etc/nginx/sites-enabled/` | Daftar konfigurasi yang **benar-benar dimuat** Nginx saat reload. | **Symbolic link** (`ln -s`) ke berkas di `sites-available/`. **Jangan** menulis berkas asli di sini. |

> Dengan pola symlink ini, mematikan situs cukup `rm` symlink-nya tanpa
> menghapus konfigurasi aslinya — aman untuk rollback.

### 3.1 Mengisi `sites-available/server3bigdata`

```bash
# Buat & buka berkas baru
sudo nano /etc/nginx/sites-available/server3bigdata
```

Tempel **seluruh blok `nginx { ... }`** dari §2 ke dalam editor, lalu
simpan (`Ctrl+O`, `Enter`, `Ctrl+X`).

Alternatif tanpa editor — pakai `tee` heredoc langsung dari shell:

```bash
sudo tee /etc/nginx/sites-available/server3bigdata > /dev/null <<'EOF'
upstream datacenter_api {
    server 127.0.0.1:3000;
    keepalive 32;
}

limit_req_zone $binary_remote_addr zone=api_rl:10m rate=20r/s;

server {
    listen 3003;
    listen [::]:3003;
    server_name 10.2.4.105;

    client_max_body_size 64k;
    client_body_timeout  10s;
    send_timeout         10s;

    access_log /var/log/nginx/server3bigdata.access.log;
    error_log  /var/log/nginx/server3bigdata.error.log warn;

    location = /health {
        proxy_pass         http://datacenter_api;
        proxy_http_version 1.1;
        proxy_set_header   Host              \$host;
        proxy_set_header   X-Real-IP         \$remote_addr;
        proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto \$scheme;
        access_log off;
    }

    location /api/ {
        limit_req zone=api_rl burst=40 nodelay;

        proxy_pass         http://datacenter_api;
        proxy_http_version 1.1;
        proxy_set_header   Host              \$host;
        proxy_set_header   X-Real-IP         \$remote_addr;
        proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto \$scheme;
        proxy_set_header   Connection        "";

        proxy_connect_timeout 5s;
        proxy_send_timeout    10s;
        proxy_read_timeout    10s;

        proxy_buffering off;
        proxy_request_buffering off;
    }

    location / {
        return 404;
    }
}
EOF
```

> Catatan: di dalam heredoc shell, variabel Nginx (`$host`, `$scheme`,
> dst.) di-escape menjadi `\$` agar **tidak** di-interpolasi oleh Bash.
> Jika menulis via `nano`, **JANGAN** pakai backslash — tulis `$host`
> apa adanya seperti contoh §2.

Verifikasi isi tersimpan benar:
```bash
sudo cat /etc/nginx/sites-available/server3bigdata | head -20
```

### 3.2 Mengisi `sites-enabled/server3bigdata` (symlink)

```bash
# Buat symbolic link — INI cara resmi "mengaktifkan" situs
sudo ln -s /etc/nginx/sites-available/server3bigdata \
           /etc/nginx/sites-enabled/server3bigdata

# Pastikan symlink terbentuk dan menunjuk ke target yang benar
ls -l /etc/nginx/sites-enabled/server3bigdata
# Output diharapkan:
# lrwxrwxrwx ... server3bigdata -> /etc/nginx/sites-available/server3bigdata
```

(Opsional) Hapus default Nginx agar tidak bentrok di port 80:
```bash
sudo rm -f /etc/nginx/sites-enabled/default
```

### 3.3 Tes & Reload

```bash
# Validasi sintaks (WAJIB sebelum reload)
sudo nginx -t
# → nginx: configuration file /etc/nginx/nginx.conf test is successful

# Reload tanpa memutus koneksi yang sedang berjalan
sudo systemctl reload nginx
```

### 3.4 Menonaktifkan kembali (jika perlu)

```bash
# Cukup hapus symlink — berkas asli di sites-available tetap aman
sudo rm /etc/nginx/sites-enabled/server3bigdata
sudo nginx -t && sudo systemctl reload nginx
```

### 3.5 Cek dari komputer lain

```bash
curl http://10.2.4.105:3003/health
# → {"status":"ok","service":"datacenter-api"}
```

---

## 4. Menjaga Fastify Tetap Hidup

Nginx hanya **proxy**; proses Node-nya harus dijaga oleh process manager.

### Opsi A — `systemd` (rekomendasi untuk produksi Linux)

Buat berkas `/etc/systemd/system/datacenter-api.service`:

```ini
[Unit]
Description=Fastify Datacenter API
After=network.target mysql.service

[Service]
Type=simple
WorkingDirectory=/var/www/datacenter-api
EnvironmentFile=/var/www/datacenter-api/.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
User=www-data
Group=www-data
StandardOutput=append:/var/log/datacenter-api.log
StandardError=append:/var/log/datacenter-api.err.log

[Install]
WantedBy=multi-user.target
```

Aktifkan:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now datacenter-api
sudo systemctl status datacenter-api
```

### Opsi B — `pm2`

```bash
npm i -g pm2
pm2 start server.js --name datacenter-api
pm2 save
pm2 startup        # jalankan perintah yang dicetak agar auto-start saat boot
```

---

## 5. Diagram Aliran Request

```
ESP32 / n8n  ──HTTP──►  Nginx :3003  ──proxy_pass──►  Fastify 127.0.0.1:3000  ──►  MySQL
                          (rate-limit,                    (validasi DTO,
                           header, log)                    Prepared Stmt)
```

---

## 6. Checklist Verifikasi

- [ ] `sudo nginx -t` → `syntax is ok` & `test is successful`.
- [ ] `systemctl status datacenter-api` → `active (running)`.
- [ ] `curl http://10.2.4.105:3003/health` → `{"status":"ok",...}`.
- [ ] `curl -X POST http://10.2.4.105:3003/api/sensor/ingest -d '{...}'` → `201`.
- [ ] Log `/var/log/nginx/server3bigdata.access.log` mencatat IP klien asli (bukan `127.0.0.1`).
- [ ] Hit ke `http://10.2.4.105:3003/` (root) → `404` (tidak melayani static file).

---

## 7. (Opsional) HTTPS dengan Let's Encrypt

Jika nantinya server diberi domain publik, ubah `listen 3003;` menjadi
`listen 443 ssl http2;` lalu pasang sertifikat:

```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d api.example.com
```

Certbot akan otomatis menyuntikkan blok `ssl_certificate` ke berkas
`sites-available/server3bigdata` di atas.



server {
    listen 3003;
    listen [::]:3003;
    server_name 10.2.4.105;

    # The root directory is your project's build folder
    root /var/www/PreviewOnly-Dash/build;
    index index.html index.htm;

    location / {
        # This is the key part for single-page applications (SPAs) like React.
        # It tries to find a file, then a directory, and if it fails,
        # it falls back to index.html to let React Router handle the URL.
        try_files $uri $uri/ /index.html;
    }
}

