1. Lingkungan Eksekusi & Dependensi (Runtime Environment)Kita tidak menggunakan Express.js. Kita menggunakan Fastify karena framework ini dirancang khusus untuk memproses throughput JSON dalam jumlah masif dengan latensi terendah (Edge-IoT standard).Runtime: Node.js v18.x (LTS) atau lebih tinggi.Core Dependencies:fastify (Web Framework).mysql2 (Driver Database dengan dukungan asinkronus/Promise).dotenv (Manajemen Environment Variables untuk keamanan kredensial).2. Anatomi Fungsi Internal (Core Functions)Di dalam backend Node.js, terdapat tiga fungsi utama (Handlers) yang bekerja secara terisolasi untuk mematuhi prinsip Single Responsibility.Nama Fungsi / MethodTipePenjelasan Logika Sistem (Zero-Gap Logic)createPool()SystemMembangun kolam koneksi (Connection Pooling) ke MySQL. Mencegah server kehabisan memori TCP dengan membatasi maksimal 10 koneksi konstan. Menolak koneksi baru jika antrean penuh (mencegah DDoS internal).ingestThermalData()HandlerFungsi asinkronus yang mengekstraksi JSON dari ESP32. Membongkar (destructuring) objek temperature dan humidity. Memvalidasi eksistensi data, lalu mengeksekusi INSERT INTO thermal_logs.fetchLatestMetrics()HandlerFungsi eksekusi cepat. Menjalankan query SELECT dengan limitasi absolut (LIMIT 1). Mentransformasi data datar dari MySQL menjadi struktur JSON hierarkis untuk dikonsumsi oleh n8n.logAiMitigation()HandlerFungsi pencatatan pasif. Menerima data hasil penalaran Cloud LLM (Gemini) dari webhook n8n dan mencatat keputusan tersebut ke tabel mitigation_logs sebagai audit trail.3. Kontrak Data API (API Blueprint & DTO)Ini adalah spesifikasi lalu lintas data yang masuk dan keluar dari peladen Anda. Jika pengiriman data tidak sesuai format ini, Node.js akan otomatis menolaknya (Fail-Safe).A. Endpoint: Menerima Data IoT ESP32Path: POST /api/sensor/ingestValidasi Keamanan: Menggunakan Prepared Statements (?) untuk mencegah serangan SQL Injection saat memasukkan data Edge.Expected Request Body (Data Transfer Object):JSON{
  "device_id": "String",
  "window_start": "Integer (Unix Timestamp)",
  "window_end": "Integer (Unix Timestamp)",
  "temperature": {
    "max": "Float", "max_ts": "Integer",
    "min": "Float", "min_ts": "Integer",
    "avg": "Float"
  },
  "humidity": {
    "max": "Float", "max_ts": "Integer",
    "min": "Float", "min_ts": "Integer",
    "avg": "Float"
  }
}
B. Endpoint: Menyajikan Data untuk Orkestrator (n8n)Path: GET /api/sensor/latestOptimasi Performa: Query SQL ORDER BY created_at DESC dikawal oleh B-Tree Indexing di database, memastikan pencarian data 1 baris terakhir dari jutaan baris dieksekusi dalam kompleksitas waktu $O(1)$, bukan $O(N)$.Standardized Response (Ke n8n):JSON{
  "status": "success",
  "data": {
    "timestamp_sistem": "2026-04-30T12:00:00.000Z",
    "suhu": {
      "rata_rata": 31.8,
      "puncak": 32.5
    },
    "kelembapan": {
      "rata_rata": 62.5,
      "puncak": 65.2
    }
  }
}
C. Endpoint: Pencatatan Jejak Audit AIPath: POST /api/mitigasi/logExpected Request Body (Dari n8n):JSON{
  "magnitudo": "Float",
  "jarak_km": "Float",
  "suhu_referensi": "Float",
  "status_bahaya": "String (Aman | Waspada | Kritis)",
  "rekomendasi_ai": "String (Teks keputusan dari Gemini)"
}
4. Standar Kode Produksi (Clean Architecture Implementation)Untuk menjaga Clean Architecture, alih-alih menumpuk semua kode dalam satu file server.js, struktur peladen Anda idealnya dipecah menjadi pola Controller-Route:Plaintext/datacenter-api
├── .env                  # Menyimpan kredensial DB (DB_HOST, DB_USER, DB_PASS)
├── package.json          # List dependensi npm
├── /config
│   └── database.js       # Modul inisialisasi MySQL Pool
├── /controllers
│   ├── sensorLog.js      # Logika ingestThermalData & fetchLatestMetrics
│   └── mitigationLog.js  # Logika logAiMitigation
├── /routes
│   └── api.js            # Pemetaan URL ke Controller
└── server.js             # Entry point (Bootstrap Fastify)