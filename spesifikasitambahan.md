SPESIFIKASI TEKNIS (PRD): Node.js BMKG Ingestion & n8n Webhook Trigger

1. Konteks Arsitektur (The Event-Driven Approach)

Dokumen ini mendefinisikan penambahan modul baru pada peladen backend Fastify (Node.js) yang sudah ada. Tujuannya adalah memindahkan beban polling dari n8n ke peladen lokal. Node.js akan bertindak sebagai "Penjaga Gerbang Seismik" yang secara proaktif mengecek API BMKG, melakukan deduplikasi (State Management), dan hanya membangunkan n8n jika terdeteksi gempa bumi baru.

2. Definisi Kebutuhan (Requirements)

Target API BMKG: https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json

Target Webhook n8n: http://IP_N8N_ANDA:5678/webhook/gempa-baru

Interval Eksekusi: Setiap 1 Menit (60.000 milidetik).

Dependensi Tambahan: axios (untuk HTTP Request). Dilarang menggunakan library cron yang berat; gunakan fungsi bawaan Node.js setInterval.

3. Logika Deduplikasi (Zero-Gap State Management)

Karena sistem mengecek setiap 1 menit, sedangkan gempa BMKG mungkin diam selama berhari-hari, kita wajib mencegah Spam Webhook ke n8n.

State Initialization: Buat sebuah variabel global di dalam RAM Node.js (misal: let lastQuakeDateTime = "";). Tidak perlu masuk ke database MySQL untuk menghemat I/O, karena data ini hanya bersifat transient (sementara).

Comparison Logic: Setiap kali data JSON ditarik dari BMKG, ambil atribut Tanggal dan Jam. Gabungkan keduanya menjadi sebuah string identitas (contoh: "12 Mei 2026 14:30:12 WIB").

Decision Tree:

Jika string identitas saat ini SAMA dengan lastQuakeDateTime, abaikan dan hentikan proses (return).

Jika string identitas BERBEDA, perbarui lastQuakeDateTime dengan nilai baru tersebut, lalu Tembakkan Webhook ke n8n.

4. Struktur Payload Webhook (Data Contract)

Saat Node.js menembak POST Request ke n8n, ia wajib membungkus objek gempa asli dari BMKG ke dalam key gempa_data. Ini agar Code Node di n8n yang sudah kita rancang tidak rusak ($input.first().json.body.gempa_data).

{
  "event_type": "new_earthquake",
  "triggered_at": "2026-04-30T14:21:00Z",
  "gempa_data": {
    "Tanggal": "30 Apr 2026",
    "Jam": "21:15:00 WIB",
    "Coordinates": "-8.54, 110.12",
    "Magnitude": "5.2",
    "Kedalaman": "10 km",
    "Wilayah": "15 km BaratDaya BANTUL-DIY",
    "Potensi": "Tidak berpotensi tsunami"
  }
}


5. Implementasi Kode (Prompt untuk Integrasi ke server.js)

Tambahkan blok kode Self-Invoking Polling ini di bagian paling bawah file server.js Anda (sebelum pemanggilan fungsi start();).

// --- MODUL BMKG INGESTION & N8N TRIGGER ---
const N8N_GEMPA_WEBHOOK = 'http://IP_N8N_ANDA:5678/webhook/gempa-baru';
const BMKG_API_URL = '[https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json](https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json)';

// In-memory state untuk deduplikasi (Tidak membebani MySQL)
let lastQuakeDateTime = "";

async function checkBMKG() {
    try {
        const response = await axios.get(BMKG_API_URL, { timeout: 10000 }); // Timeout 10 detik
        const gempa = response.data?.Infogempa?.gempa;
        
        if (!gempa) return; // Fail-safe jika API BMKG mengembalikan struktur yang salah

        // 1. Buat String Identitas Unik berdasarkan Waktu Gempa
        const currentQuakeID = `${gempa.Tanggal}_${gempa.Jam}`;

        // 2. Logika Deduplikasi
        if (currentQuakeID === lastQuakeDateTime) {
            // Gempa lama, abaikan.
            return; 
        }

        app.log.info(`[SEISMIC ALERT] Gempa BARU terdeteksi dari BMKG: M ${gempa.Magnitude} di ${gempa.Wilayah}`);
        
        // 3. Update State Lokal
        lastQuakeDateTime = currentQuakeID;

        // 4. Tembakkan Webhook ke n8n (Asynchronous non-blocking)
        axios.post(N8N_GEMPA_WEBHOOK, {
            event_type: "new_earthquake",
            triggered_at: new Date().toISOString(),
            gempa_data: gempa
        }).catch(err => app.log.error(`[N8N ERROR] Gagal memicu webhook n8n: ${err.message}`));

    } catch (error) {
        // Fail-safe: Jangan matikan server jika server BMKG down
        app.log.error(`[BMKG ERROR] Gagal menarik data dari BMKG: ${error.message}`);
    }
}

// Eksekusi pertama kali saat server Node.js menyala (setelah delay 5 detik)
setTimeout(checkBMKG, 5000);

// Jadwalkan eksekusi berulang setiap 1 Menit (60.000 milidetik)
setInterval(checkBMKG, 60000);


6. Syarat Eksekusi Mutlak (Fail-Safe)

Handling Kegagalan BMKG: API publik BMKG sering kali down atau mengalami timeout. Fungsi checkBMKG() wajib dibungkus blok try-catch agar kegagalan permintaan HTTP ke BMKG tidak menghentikan (crash) keseluruhan server Node.js (yang berakibat gagalnya penerimaan data suhu dari IoT).

Timeout: Set timeout maksimum pada HTTP GET (misal: 10 detik). Jika BMKG tidak merespons, batalkan permintaan tersebut untuk menghemat sumber daya Event Loop Node.js.