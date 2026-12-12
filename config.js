// =========================================================
// KONFIGURASI UTAMA SISTEM TES KRAEPELIN — KINENTA V2.1
// =========================================================

const APP_CONFIG = {
  // Ubah ke true jika ingin paksa mode offline (simpan di browser/localStorage)
  FORCE_OFFLINE: false,

  // Kredensial Admin HR (Login lewat index.html)
  ADMIN: {
    username: "admin-kinenta",
    token: "2027"
  },

  // Pengaturan Default Tes (Standar Lembar Kraepelin: 50 kolom × 27 soal × 30 dtk = 25 menit)
  TEST: {
    soalPerSesi: 27,        // Jumlah soal penjumlahan per kolom
    detikPerSesi: 30,       // Durasi waktu per kolom (detik)
    jumlahSesi: 50,         // Total kolom (50 × 30 dtk = 25 menit)
    transitionLockMs: 300,  // Jeda pengunci input saat pindah kolom (0,3 detik)
    stageCountdownSec: 5,   // Aba-aba bioskop sebelum mulai (5, 4, 3, 2, 1, 0)
    stageWarningMin: 5      // Stopwatch layar proyektor berubah merah pada sisa ≤ 5 menit
  },

  // Pengaturan Default Token Batch
  DEFAULT_TOKEN_HOURS: 6,
  DEFAULT_TOKEN_MODE: "serentak", // Default selalu "serentak" ("serentak" | "mandiri")

  // Default Batas Minimal Skor Benar untuk Kategori Rekomendasi Psikologi (Editable di Admin)
  DEFAULT_RECOMMENDATION_THRESHOLDS: {
    sangatDisarankan: 900,  // >= 900 benar -> Sangat Disarankan
    disarankan: 700,        // >= 700 benar -> Disarankan
    dipertimbangkan: 500    // >= 500 benar -> Dipertimbangkan; di bawahnya -> Kurang Disarankan
  },

  // Konfigurasi Firebase RTDB
  FIREBASE: {
    apiKey: "AIzaSyDzJvjLgbqDZHzZ7k-Fs3GCCReL_QuFEk4",
    authDomain: "recruitment-test-80b04.firebaseapp.com",
    databaseURL: "https://recruitment-test-80b04-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "recruitment-test-80b04",
    storageBucket: "recruitment-test-80b04.firebasestorage.app",
    messagingSenderId: "906650973033",
    appId: "1:906650973033:web:25068e20471516d01b83f8"
  }
};

// =========================================================
// SHARED UTILITIES (NORMALISASI NAMA, FORMAT TANGGAL, HELPER)
// =========================================================

const AppUtils = (() => {
  function normalizeName(name) {
    return String(name || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  }

  function makeNameKey(name) {
    const cleaned = normalizeName(name)
      .replace(/[.#$\[\]\/\\]/g, "")
      .replace(/\s+/g, "_")
      .replace(/[^a-z0-9_-]/g, "");
    return cleaned || "peserta_" + Math.abs(hashCode(String(name || "")));
  }

  function hashCode(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return h;
  }

  function formatDateDDMMYYYY(ts) {
    const d = ts ? new Date(ts) : new Date();
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }

  function sanitizeFilename(str) {
    return String(str || "")
      .replace(/[\/\\:*?"<>|]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildPdfFilename(resultObj) {
    const token = sanitizeFilename(resultObj.token || "0000");
    const benar = Number(resultObj.totalBenar || 0);
    const nama = sanitizeFilename(resultObj.nama || "Peserta");
    const tgl = formatDateDDMMYYYY(resultObj.submittedAt || Date.now());
    return `${token} ${benar} ${nama} ${tgl}`;
  }

  function getTokenMode(tokenData) {
    if (tokenData && (tokenData.mode === "mandiri" || tokenData.mode === "serentak")) {
      return tokenData.mode;
    }
    return APP_CONFIG.DEFAULT_TOKEN_MODE;
  }

  function getTokenStage(tokenData) {
    if (tokenData && tokenData.stage && typeof tokenData.stage === "object") {
      return tokenData.stage;
    }
    return { status: "idle", resetNonce: 0 };
  }

  function getTotalTestDurationSec(cfg = APP_CONFIG.TEST) {
    const sesi = Number(cfg.jumlahSesi || APP_CONFIG.TEST.jumlahSesi);
    const detik = Number(cfg.detikPerSesi || APP_CONFIG.TEST.detikPerSesi);
    return sesi * detik;
  }

  return {
    normalizeName,
    makeNameKey,
    formatDateDDMMYYYY,
    sanitizeFilename,
    buildPdfFilename,
    getTokenMode,
    getTokenStage,
    getTotalTestDurationSec
  };
})();

// =========================================================
// ENGINE REKOMENDASI PSIKOLOGI (BERBASIS SKOR BENAR MINIMAL)
// =========================================================

const RecommendationEngine = (() => {
  const CATEGORIES = [
    {
      key: "sangatDisarankan",
      label: "Sangat Disarankan",
      shortLabel: "Sangat Disarankan",
      color: "#10b981",
      badgeClass: "b-green",
      dotClass: "dot-green",
      rank: 4
    },
    {
      key: "disarankan",
      label: "Disarankan",
      shortLabel: "Disarankan",
      color: "#38bdf8",
      badgeClass: "b-sky",
      dotClass: "dot-sky",
      rank: 3
    },
    {
      key: "dipertimbangkan",
      label: "Dipertimbangkan",
      shortLabel: "Dipertimbangkan",
      color: "#f59e0b",
      badgeClass: "b-amber",
      dotClass: "dot-amber",
      rank: 2
    },
    {
      key: "kurangDisarankan",
      label: "Kurang Disarankan",
      shortLabel: "Kurang Disarankan",
      color: "#ef4444",
      badgeClass: "b-red",
      dotClass: "dot-red",
      rank: 1
    }
  ];

  function getDefaults() {
    return {
      sangatDisarankan: Number(APP_CONFIG.DEFAULT_RECOMMENDATION_THRESHOLDS.sangatDisarankan ?? 900),
      disarankan: Number(APP_CONFIG.DEFAULT_RECOMMENDATION_THRESHOLDS.disarankan ?? 700),
      dipertimbangkan: Number(APP_CONFIG.DEFAULT_RECOMMENDATION_THRESHOLDS.dipertimbangkan ?? 500)
    };
  }

  // Validasi angka minimal agar selalu berurutan (Sangat Disarankan >= Disarankan >= Dipertimbangkan >= 0)
  function sanitizeThresholds(raw) {
    const def = getDefaults();
    if (!raw || typeof raw !== "object") return def;

    const toNonNegInt = (val, fallback) => {
      const n = parseInt(val, 10);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };

    let dipertimbangkan = toNonNegInt(raw.dipertimbangkan, def.dipertimbangkan);
    let disarankan = toNonNegInt(raw.disarankan, def.disarankan);
    let sangatDisarankan = toNonNegInt(raw.sangatDisarankan, def.sangatDisarankan);

    if (disarankan < dipertimbangkan) disarankan = dipertimbangkan;
    if (sangatDisarankan < disarankan) sangatDisarankan = disarankan;

    return {
      sangatDisarankan,
      disarankan,
      dipertimbangkan
    };
  }

  function evaluate(totalBenar, thresholds) {
    const t = sanitizeThresholds(thresholds);
    const score = Number(totalBenar || 0);

    if (score >= t.sangatDisarankan) return CATEGORIES[0];
    if (score >= t.disarankan) return CATEGORIES[1];
    if (score >= t.dipertimbangkan) return CATEGORIES[2];
    return CATEGORIES[3];
  }

  function summarizeList(items = [], thresholds) {
    const t = sanitizeThresholds(thresholds);
    const counts = {
      sangatDisarankan: 0,
      disarankan: 0,
      dipertimbangkan: 0,
      kurangDisarankan: 0
    };

    const total = Array.isArray(items) ? items.length : 0;
    if (total > 0) {
      items.forEach((item) => {
        const cat = evaluate(item.totalBenar, t);
        counts[cat.key]++;
      });
    }

    const segments = CATEGORIES.map((cat) => {
      const count = counts[cat.key];
      const pct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
      return {
        ...cat,
        count,
        pct
      };
    });

    return {
      total,
      thresholds: t,
      counts,
      segments
    };
  }

  return {
    CATEGORIES,
    getDefaults,
    sanitizeThresholds,
    evaluate,
    summarizeList
  };
})();

// =========================================================
// ANALYZER 5 ASPEK KRAEPELIN (PANKER, TIANKER, JANKER, HANKER, ADAPTASI)
// =========================================================

const KraepelinAnalyzer = (() => {
  function round(num, decimals = 2) {
    const factor = Math.pow(10, decimals);
    return Math.round((Number(num) || 0) * factor) / factor;
  }

  function calculate(sesiDetail = [], configSnapshot = APP_CONFIG.TEST) {
    const list = Array.isArray(sesiDetail) ? sesiDetail : [];
    const n = list.length;

    const soalPerSesi = (configSnapshot && configSnapshot.soalPerSesi) || APP_CONFIG.TEST.soalPerSesi;
    const detikPerSesi = (configSnapshot && configSnapshot.detikPerSesi) || APP_CONFIG.TEST.detikPerSesi;

    const totalBenar = list.reduce((sum, s) => sum + (s.benar || 0), 0);
    const totalSalah = list.reduce((sum, s) => sum + (s.salah || 0), 0);
    const totalDijawab = totalBenar + totalSalah;

    if (n === 0) {
      return {
        akurasiPersen: 0,
        penilaian: {
          panker: { nilai: 0, satuan: "benar/kolom", kategori: "Tidak Terukur" },
          tianker: { totalSalah: 0, akurasiPersen: 0, kategori: "Tidak Terukur" },
          janker: { rentang: 0, min: 0, max: 0, standarDeviasi: 0, kategori: "Tidak Terukur" },
          hanker: { slope: 0, perubahanTren: 0, arah: "Datar", kategori: "Tidak Terukur" },
          adaptasi: { rataAwal: 0, rataTotal: 0, selisih: 0, tipeKurva: "Tidak Terukur" }
        }
      };
    }

    const values = list.map((s) => s.benar || 0);

    // 1. PANKER (Kecepatan Kerja = rata-rata benar per kolom)
    const pankerNilai = round(totalBenar / n, 2);
    let pankerKategori = "Sedang";
    if (totalDijawab === 0) {
      pankerKategori = "Tidak Ada Jawaban";
    } else if (soalPerSesi <= 20) {
      const pctTarget = (pankerNilai / soalPerSesi) * 100;
      if (pctTarget >= 80) pankerKategori = "Tinggi (Skala Trial)";
      else if (pctTarget >= 55) pankerKategori = "Cukup (Skala Trial)";
      else pankerKategori = "Rendah (Skala Trial)";
    } else {
      const laju30Dtk = pankerNilai * (30 / Math.max(1, detikPerSesi));
      if (laju30Dtk >= 25) pankerKategori = "Sangat Cepat";
      else if (laju30Dtk >= 18) pankerKategori = "Cepat";
      else if (laju30Dtk >= 12) pankerKategori = "Sedang";
      else pankerKategori = "Lambat";
    }

    // 2. TIANKER (Ketelitian Kerja = total salah & persentase akurasi)
    const akurasiPersen = totalDijawab > 0 ? round((totalBenar / totalDijawab) * 100, 1) : 0;
    let tiankerKategori = "Kurang Teliti";
    if (totalDijawab === 0) tiankerKategori = "Tidak Ada Jawaban";
    else if (akurasiPersen >= 97) tiankerKategori = "Sangat Teliti";
    else if (akurasiPersen >= 92) tiankerKategori = "Teliti";
    else if (akurasiPersen >= 85) tiankerKategori = "Cukup Teliti";

    // 3. JANKER (Keajegan / Stabilitas = rentang Max-Min & Standar Deviasi)
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const rentang = maxVal - minVal;
    const mean = totalBenar / n;
    const variance = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / n;
    const standarDeviasi = round(Math.sqrt(variance), 2);
    const cvPersen = mean > 0 ? (standarDeviasi / mean) * 100 : 0;

    let jankerKategori = "Fluktuatif";
    if (totalDijawab === 0) jankerKategori = "Tidak Terukur";
    else if (standarDeviasi <= 1.5 || cvPersen <= 12) jankerKategori = "Sangat Stabil (Ajeg)";
    else if (standarDeviasi <= 3.0 || cvPersen <= 22) jankerKategori = "Stabil";
    else if (standarDeviasi <= 4.5) jankerKategori = "Cukup Stabil";

    // 4. HANKER (Ketahanan Kerja = kemiringan/slope regresi linear kolom 1..n)
    let slope = 0;
    if (n >= 2) {
      let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
      for (let i = 0; i < n; i++) {
        const x = i + 1;
        const y = values[i];
        sumX += x;
        sumY += y;
        sumXY += x * y;
        sumX2 += x * x;
      }
      const denom = n * sumX2 - sumX * sumX;
      if (denom !== 0) {
        slope = (n * sumXY - sumX * sumY) / denom;
      }
    }
    const slopeRounded = round(slope, 3);
    const perubahanTren = round(slope * (n - 1), 2);

    let hankerArah = "Datar / Stabil";
    let hankerKategori = "Daya Tahan Stabil";
    if (totalDijawab === 0) {
      hankerArah = "Tidak Terukur";
      hankerKategori = "Tidak Terukur";
    } else if (perubahanTren >= 1.0) {
      hankerArah = "Meningkat";
      hankerKategori = "Daya Tahan Sangat Baik";
    } else if (perubahanTren <= -2.5) {
      hankerArah = "Menurun";
      hankerKategori = "Cepat Lelah";
    } else if (perubahanTren <= -1.0) {
      hankerArah = "Sedikit Menurun";
      hankerKategori = "Mulai Lelah";
    }

    // 5. TIPE KURVA / ADAPTASI (Perbandingan 30% kolom awal vs rata-rata total)
    const earlyCount = Math.max(1, Math.floor(n * 0.3));
    const earlySum = values.slice(0, earlyCount).reduce((acc, v) => acc + v, 0);
    const rataAwal = round(earlySum / earlyCount, 2);
    const selisihAwal = round(rataAwal - pankerNilai, 2);
    const persenSelisih = mean > 0 ? ((rataAwal - mean) / mean) * 100 : 0;

    let tipeKurva = "Adaptasi Stabil";
    if (totalDijawab === 0) {
      tipeKurva = "Tidak Terukur";
    } else if (persenSelisih >= 12) {
      tipeKurva = "Cepat Panas (Start Tinggi)";
    } else if (persenSelisih <= -12) {
      tipeKurva = "Lambat Panas (Warm-up)";
    }

    return {
      akurasiPersen,
      penilaian: {
        panker: {
          nilai: pankerNilai,
          satuan: "benar/kolom",
          kategori: pankerKategori
        },
        tianker: {
          totalSalah: totalSalah,
          akurasiPersen: akurasiPersen,
          kategori: tiankerKategori
        },
        janker: {
          rentang: rentang,
          min: minVal,
          max: maxVal,
          standarDeviasi: standarDeviasi,
          kategori: jankerKategori
        },
        hanker: {
          slope: slopeRounded,
          perubahanTren: perubahanTren,
          arah: hankerArah,
          kategori: hankerKategori
        },
        adaptasi: {
          rataAwal: rataAwal,
          rataTotal: pankerNilai,
          selisih: selisihAwal,
          tipeKurva: tipeKurva
        }
      }
    };
  }

  return { calculate };
})();

// =========================================================
// DATABASE ADAPTER V2.1 (FIREBASE RTDB + SYNC JAM + SETTINGS)
// =========================================================

const AppDB = (() => {
  const LOCAL_KEYS = {
    tokens: "krp_offline_tokens",
    results: "krp_offline_results",
    thresholds: "krp_recommendation_thresholds"
  };

  // Node internal di bawah /tokens agar langsung berjalan di Rules RTDB tanpa ubah Firebase Console
  const SYSTEM_SETTINGS_NODE = "_system_settings";

  let db = null;
  let onlineMode = false;
  let serverTimeOffset = 0;

  if (!APP_CONFIG.FORCE_OFFLINE && typeof firebase !== "undefined") {
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(APP_CONFIG.FIREBASE);
      }
      db = firebase.database();
      onlineMode = true;

      // Sinkronisasi offset jam server agar countdown serentak presisi di semua perangkat
      db.ref(".info/serverTimeOffset").on("value", (snap) => {
        serverTimeOffset = Number(snap.val() || 0);
      });
    } catch (err) {
      console.warn("Firebase gagal dimuat, beralih ke mode offline:", err);
      onlineMode = false;
    }
  }

  function readLocal(key, fallback = {}) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeLocal(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
  }

  function nowServer() {
    return Date.now() + serverTimeOffset;
  }

  // Saring node sistem internal (diawali "_") agar tidak tampil sebagai token peserta
  function filterPublicTokens(rawMap) {
    const clean = {};
    Object.entries(rawMap || {}).forEach(([code, val]) => {
      if (!String(code).startsWith("_") && val && typeof val === "object") {
        clean[code] = val;
      }
    });
    return clean;
  }

  return {
    isOnline() {
      return onlineMode;
    },

    now() {
      return nowServer();
    },

    // --- OPERASI STANDAR NILAI MINIMAL REKOMENDASI (EDITABLE VIA ADMIN) ---
    async saveRecommendationThresholds(thresholds) {
      const sanitized = RecommendationEngine.sanitizeThresholds(thresholds);
      writeLocal(LOCAL_KEYS.thresholds, sanitized);

      if (onlineMode) {
        return db
          .ref(`tokens/${SYSTEM_SETTINGS_NODE}/recommendationThresholds`)
          .set({
            ...sanitized,
            updatedAt: nowServer()
          });
      }
      return sanitized;
    },

    listenRecommendationThresholds(callback) {
      const localCached = RecommendationEngine.sanitizeThresholds(
        readLocal(LOCAL_KEYS.thresholds, RecommendationEngine.getDefaults())
      );

      if (onlineMode) {
        const ref = db.ref(`tokens/${SYSTEM_SETTINGS_NODE}/recommendationThresholds`);
        const handler = (snap) => {
          if (snap.exists()) {
            const val = RecommendationEngine.sanitizeThresholds(snap.val());
            writeLocal(LOCAL_KEYS.thresholds, val);
            callback(val);
          } else {
            callback(localCached);
          }
        };
        ref.on("value", handler);
        return () => ref.off("value", handler);
      }

      callback(localCached);
      const storageHandler = (e) => {
        if (!e.key || e.key === LOCAL_KEYS.thresholds) {
          callback(
            RecommendationEngine.sanitizeThresholds(
              readLocal(LOCAL_KEYS.thresholds, RecommendationEngine.getDefaults())
            )
          );
        }
      };
      window.addEventListener("storage", storageHandler);
      return () => window.removeEventListener("storage", storageHandler);
    },

    // --- OPERASI TOKEN & MODE SERENTAK / MANDIRI ---
    async saveToken(tokenCode, tokenData) {
      if (String(tokenCode).startsWith("_")) {
        throw new Error("Kode token tidak valid.");
      }

      const payload = {
        ...tokenData,
        mode: tokenData.mode || APP_CONFIG.DEFAULT_TOKEN_MODE,
        stage: tokenData.stage || {
          status: "idle",
          resetNonce: nowServer()
        }
      };

      if (onlineMode) {
        return db.ref("tokens/" + tokenCode).set(payload);
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      all[tokenCode] = payload;
      writeLocal(LOCAL_KEYS.tokens, all);
    },

    async getToken(tokenCode) {
      if (!tokenCode || String(tokenCode).startsWith("_")) return null;

      if (onlineMode) {
        const snap = await db.ref("tokens/" + tokenCode).once("value");
        return snap.exists() ? snap.val() : null;
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      return all[tokenCode] || null;
    },

    async deleteToken(tokenCode) {
      if (!tokenCode || String(tokenCode).startsWith("_")) return;

      if (onlineMode) {
        return db.ref("tokens/" + tokenCode).remove();
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      delete all[tokenCode];
      writeLocal(LOCAL_KEYS.tokens, all);
    },

    listenTokens(callback) {
      if (onlineMode) {
        const ref = db.ref("tokens");
        const handler = (snap) => callback(filterPublicTokens(snap.val()));
        ref.on("value", handler);
        return () => ref.off("value", handler);
      }
      callback(filterPublicTokens(readLocal(LOCAL_KEYS.tokens)));
      const storageHandler = (e) => {
        if (!e.key || e.key === LOCAL_KEYS.tokens) {
          callback(filterPublicTokens(readLocal(LOCAL_KEYS.tokens)));
        }
      };
      window.addEventListener("storage", storageHandler);
      return () => window.removeEventListener("storage", storageHandler);
    },

    listenToken(tokenCode, callback) {
      if (!tokenCode || String(tokenCode).startsWith("_")) {
        callback(null);
        return () => {};
      }

      if (onlineMode) {
        const ref = db.ref("tokens/" + tokenCode);
        const handler = (snap) => callback(snap.exists() ? snap.val() : null);
        ref.on("value", handler);
        return () => ref.off("value", handler);
      }
      const emit = () => {
        const all = readLocal(LOCAL_KEYS.tokens);
        callback(all[tokenCode] || null);
      };
      emit();
      const storageHandler = (e) => {
        if (!e.key || e.key === LOCAL_KEYS.tokens) emit();
      };
      window.addEventListener("storage", storageHandler);
      return () => window.removeEventListener("storage", storageHandler);
    },

    // Switch toggle antara "serentak" dan "mandiri" di kartu token
    async setTokenMode(tokenCode, newMode) {
      const modeVal = newMode === "mandiri" ? "mandiri" : "serentak";
      const updates = { mode: modeVal };

      // Saat dialihkan ke serentak, reset stage ke idle + resetNonce baru
      // agar peserta yang telanjur mulai di mode mandiri otomatis ditarik ke ruang tunggu
      if (modeVal === "serentak") {
        updates.stage = {
          status: "idle",
          countdownStartAt: null,
          testStartAt: null,
          testEndAt: null,
          resetNonce: nowServer()
        };
      }

      if (onlineMode) {
        return db.ref("tokens/" + tokenCode).update(updates);
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      if (all[tokenCode]) {
        all[tokenCode] = { ...all[tokenCode], ...updates };
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    },

    // Admin klik "Mulai" di layar proyektor -> siarkan countdown 5..0 & durasi 25 menit serentak
    async startTokenStage(tokenCode) {
      const now = nowServer();
      const countdownSec = Number(APP_CONFIG.TEST.stageCountdownSec || 5);
      const durationSec = AppUtils.getTotalTestDurationSec(APP_CONFIG.TEST);

      // (countdownSec + 1) detik agar angka 5, 4, 3, 2, 1, 0 tampil penuh 1 detik per angka
      const countdownStartAt = now;
      const testStartAt = now + (countdownSec + 1) * 1000;
      const testEndAt = testStartAt + durationSec * 1000;

      const stagePayload = {
        status: "running",
        countdownSec,
        durationSec,
        countdownStartAt,
        testStartAt,
        testEndAt,
        startedAt: now,
        resetNonce: now
      };

      const updates = {
        mode: "serentak",
        stage: stagePayload
      };

      if (onlineMode) {
        return db.ref("tokens/" + tokenCode).update(updates);
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      if (all[tokenCode]) {
        all[tokenCode] = { ...all[tokenCode], ...updates };
        writeLocal(LOCAL_KEYS.tokens, all);
      }
      return stagePayload;
    },

    async finishTokenStage(tokenCode) {
      if (onlineMode) {
        return db.ref(`tokens/${tokenCode}/stage/status`).set("finished");
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      if (all[tokenCode] && all[tokenCode].stage) {
        all[tokenCode].stage.status = "finished";
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    },

    async resetTokenStage(tokenCode) {
      const resetPayload = {
        status: "idle",
        countdownStartAt: null,
        testStartAt: null,
        testEndAt: null,
        resetNonce: nowServer()
      };
      if (onlineMode) {
        return db.ref(`tokens/${tokenCode}/stage`).set(resetPayload);
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      if (all[tokenCode]) {
        all[tokenCode].stage = resetPayload;
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    },

    // --- OPERASI KEHADIRAN PESERTA & PROTEKSI ANTI-LOGIN GANDA ---
    async setParticipantStatus(tokenCode, nama, status, extra = {}) {
      const nameKey = AppUtils.makeNameKey(nama);
      const payload = {
        nama: String(nama || "").trim(),
        normalizedName: AppUtils.normalizeName(nama),
        status, // "waiting" | "testing" | "finished"
        connected: true,
        updatedAt: nowServer(),
        ...extra
      };

      if (onlineMode) {
        const ref = db.ref(`tokens/${tokenCode}/participants/${nameKey}`);
        if (status === "waiting") {
          ref.onDisconnect().remove();
        } else {
          ref.onDisconnect().cancel();
        }
        return ref.set(payload);
      }

      const all = readLocal(LOCAL_KEYS.tokens);
      if (all[tokenCode]) {
        if (!all[tokenCode].participants) all[tokenCode].participants = {};
        all[tokenCode].participants[nameKey] = payload;
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    },

    async removeParticipantStatus(tokenCode, nama) {
      if (!tokenCode || !nama) return;
      const nameKey = AppUtils.makeNameKey(nama);

      if (onlineMode) {
        const ref = db.ref(`tokens/${tokenCode}/participants/${nameKey}`);
        ref.onDisconnect().cancel();
        return ref.remove();
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      if (all[tokenCode] && all[tokenCode].participants) {
        delete all[tokenCode].participants[nameKey];
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    },

    async checkDuplicateLogin(tokenCode, nama) {
      const targetNorm = AppUtils.normalizeName(nama);
      const nameKey = AppUtils.makeNameKey(nama);

      if (onlineMode) {
        const [resSnap, partSnap] = await Promise.all([
          db.ref("results").once("value"),
          db.ref(`tokens/${tokenCode}/participants/${nameKey}`).once("value")
        ]);

        const allResults = resSnap.val() || {};
        const alreadyInResults = Object.values(allResults).some(
          (r) => String(r.token) === String(tokenCode) && AppUtils.normalizeName(r.nama) === targetNorm
        );
        if (alreadyInResults) {
          return { isDuplicate: true, source: "results" };
        }

        if (partSnap.exists()) {
          const p = partSnap.val();
          if (p.status === "testing" || p.status === "finished" || p.status === "waiting") {
            return { isDuplicate: true, source: "active" };
          }
        }
        return { isDuplicate: false };
      }

      const allResults = readLocal(LOCAL_KEYS.results);
      const alreadyInResults = Object.values(allResults).some(
        (r) => String(r.token) === String(tokenCode) && AppUtils.normalizeName(r.nama) === targetNorm
      );
      if (alreadyInResults) return { isDuplicate: true, source: "results" };

      const allTokens = readLocal(LOCAL_KEYS.tokens);
      const part = allTokens[tokenCode]?.participants?.[nameKey];
      if (part && (part.status === "testing" || part.status === "finished" || part.status === "waiting")) {
        return { isDuplicate: true, source: "active" };
      }
      return { isDuplicate: false };
    },

    // --- OPERASI HASIL TES ---
    async saveResult(resultData) {
      if (onlineMode) {
        const pushed = await db.ref("results").push(resultData);
        if (resultData.token && resultData.nama) {
          await this.setParticipantStatus(resultData.token, resultData.nama, "finished");
        }
        return pushed;
      }

      const all = readLocal(LOCAL_KEYS.results);
      const id = "local_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
      all[id] = resultData;
      writeLocal(LOCAL_KEYS.results, all);
      if (resultData.token && resultData.nama) {
        await this.setParticipantStatus(resultData.token, resultData.nama, "finished");
      }
    },

    async deleteResult(resultId, tokenCode = null, nama = null) {
      let targetToken = tokenCode;
      let targetNama = nama;

      if (onlineMode) {
        if (!targetToken || !targetNama) {
          const snap = await db.ref("results/" + resultId).once("value");
          if (snap.exists()) {
            const val = snap.val();
            targetToken = targetToken || val.token;
            targetNama = targetNama || val.nama;
          }
        }
        await db.ref("results/" + resultId).remove();
        if (targetToken && targetNama) {
          await this.removeParticipantStatus(targetToken, targetNama);
        }
        return;
      }

      const all = readLocal(LOCAL_KEYS.results);
      if (all[resultId]) {
        targetToken = targetToken || all[resultId].token;
        targetNama = targetNama || all[resultId].nama;
        delete all[resultId];
        writeLocal(LOCAL_KEYS.results, all);
      }
      if (targetToken && targetNama) {
        await this.removeParticipantStatus(targetToken, targetNama);
      }
    },

    listenResults(callback) {
      if (onlineMode) {
        const ref = db.ref("results");
        const handler = (snap) => callback(snap.val() || {});
        ref.on("value", handler);
        return () => ref.off("value", handler);
      }
      callback(readLocal(LOCAL_KEYS.results));
      const storageHandler = (e) => {
        if (!e.key || e.key === LOCAL_KEYS.results) {
          callback(readLocal(LOCAL_KEYS.results));
        }
      };
      window.addEventListener("storage", storageHandler);
      return () => window.removeEventListener("storage", storageHandler);
    },

    listenResultsByToken(tokenCode, callback) {
      return this.listenResults((allObj) => {
        const filtered = Object.entries(allObj || {})
          .filter(([, val]) => String(val.token) === String(tokenCode))
          .map(([id, val]) => ({ id, ...val }));
        callback(filtered);
      });
    },

    async clearAllResults() {
      if (onlineMode) {
        await db.ref("results").remove();
        const tokSnap = await db.ref("tokens").once("value");
        const allTokens = filterPublicTokens(tokSnap.val());
        const updates = {};
        Object.keys(allTokens).forEach((code) => {
          const parts = allTokens[code].participants || {};
          Object.keys(parts).forEach((nameKey) => {
            if (parts[nameKey].status === "finished") {
              updates[`tokens/${code}/participants/${nameKey}`] = null;
            }
          });
        });
        if (Object.keys(updates).length > 0) {
          await db.ref().update(updates);
        }
        return;
      }

      writeLocal(LOCAL_KEYS.results, {});
      const allTokens = readLocal(LOCAL_KEYS.tokens);
      Object.keys(allTokens).forEach((code) => {
        if (String(code).startsWith("_")) return;
        const parts = allTokens[code].participants || {};
        Object.keys(parts).forEach((nameKey) => {
          if (parts[nameKey].status === "finished") delete parts[nameKey];
        });
      });
      writeLocal(LOCAL_KEYS.tokens, allTokens);
    },

    async clearExpiredTokens() {
      const now = nowServer();
      if (onlineMode) {
        const snap = await db.ref("tokens").once("value");
        const all = filterPublicTokens(snap.val());
        const updates = {};
        Object.keys(all).forEach((code) => {
          if (all[code].expiresAt <= now) {
            updates[code] = null;
          }
        });
        if (Object.keys(updates).length > 0) {
          return db.ref("tokens").update(updates);
        }
      } else {
        const all = readLocal(LOCAL_KEYS.tokens);
        Object.keys(all).forEach((code) => {
          if (!String(code).startsWith("_") && all[code].expiresAt <= now) {
            delete all[code];
          }
        });
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    }
  };
})();
