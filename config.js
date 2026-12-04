// =========================================================
// KONFIGURASI UTAMA SISTEM TES KRAEPELIN — KINENTA (v1.4)
// =========================================================

const APP_CONFIG = {
  // Ubah ke true jika ingin paksa mode offline (simpan di browser/localStorage)
  FORCE_OFFLINE: false,

  // Kredensial Admin HR (Login lewat index.html)
  ADMIN: {
    username: "admin-kinenta",
    token: "2027"
  },

  // Pengaturan Tes Sesuai Data Asli (Kraepelin_Dashboard_Master.xlsx)
  // Catatan: 28 angka/kolom = 27 soal penjumlahan/kolom.
  // 50 kolom x 30 detik = 25 menit (ubah detikPerSesi ke 15 untuk 12,5 menit).
  // Untuk trial cepat sementara, cukup ubah jumlahSesi misal ke 3.
  TEST: {
    useMasterData: true, // true = pakai 50 kolom asli Master Excel; false = acak
    soalPerSesi: 27,     // 27 soal penjumlahan (dari 28 angka per kolom)
    detikPerSesi: 30,    // 30 detik per kolom
    jumlahSesi: 50       // 50 kolom penuh sesuai Master Data
  },

  // Durasi aktif default token batch (jam)
  DEFAULT_TOKEN_HOURS: 6,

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
// MASTER DATA ASLI — 50 KOLOM x 28 ANGKA (POSISI 1 -> POSISI 28)
// Sumber: Kraepelin_Dashboard_Master.xlsx (Sheet: MASTER_ANGKA)
// =========================================================

const MASTER_KRAEPELIN_COLUMNS = [
  // Kolom 01 - 05
  "4927468929562281122966479772", "3816175862465925363591769657", "5557568195758421198963239151", "5642887535787488762377652432", "1316993375939267334782972163",
  // Kolom 06 - 10
  "7173785256688797146981769286", "5716656496532427259472248345", "1197744253362668879451518855", "6144316917758267911432526577", "5391478694136327432545649919",
  // Kolom 11 - 15
  "4555389485884715439543483799", "7986626327799332785521937694", "3178942573546236386895386324", "3527224833991146925595899233", "1255548621498885954538935974",
  // Kolom 16 - 20
  "2742637648148739526639938195", "2813719492794567767655328647", "3483174596542335757338393168", "6717642946635284919179427112", "2795345559164158774578817486",
  // Kolom 21 - 25
  "6183764177239895818823266224", "9429822171942793691747561219", "4491916862214432963862229925", "1247695138765797424191487459", "2737614567327399287715226533",
  // Kolom 26 - 30
  "1814136959595395562623121472", "6738494713796287791785921561", "7565849547125942946513724723", "3325734845794773652327717318", "2923782495349656513646864395",
  // Kolom 31 - 35
  "3821321526571798874651762666", "3793686199313147429737827639", "1429941739387132281419616573", "6933586671995134931441337748", "8694973215244478326637679153",
  // Kolom 36 - 40
  "9748884228578532234828783254", "1236938296896522576856811124", "4134543527417631915171583291", "9926664634224742652176737397", "7437429175587811524228443743",
  // Kolom 41 - 45
  "2576348393349195575398597424", "1684383212755635233362284621", "6914612393587324133178914512", "4334866345851422259277181247", "4723877529886223431528667847",
  // Kolom 46 - 50
  "1844234953254263618587155931", "7424946337378373862487674248", "2424525549564989661536699327", "1629571986399861862247544759", "2668765624594483257275331915"
];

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

    // 1. PANKER (Kecepatan Kerja = rata-rata jawaban benar per kolom)
    const pankerNilai = round(totalBenar / n, 2);
    const rasioKecepatan = soalPerSesi > 0 ? (pankerNilai / soalPerSesi) * 100 : 0;
    let pankerKategori = "Lambat";
    if (totalDijawab === 0) {
      pankerKategori = "Tidak Ada Jawaban";
    } else if (rasioKecepatan >= 80) {
      pankerKategori = "Sangat Cepat";
    } else if (rasioKecepatan >= 62) {
      pankerKategori = "Cepat";
    } else if (rasioKecepatan >= 44) {
      pankerKategori = "Sedang";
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
    else if (standarDeviasi <= 1.8 || cvPersen <= 12) jankerKategori = "Sangat Stabil (Ajeg)";
    else if (standarDeviasi <= 3.2 || cvPersen <= 22) jankerKategori = "Stabil";
    else if (standarDeviasi <= 4.8) jankerKategori = "Cukup Stabil";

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
    } else if (perubahanTren >= 1.5) {
      hankerArah = "Meningkat";
      hankerKategori = "Daya Tahan Sangat Baik";
    } else if (perubahanTren <= -3.0) {
      hankerArah = "Menurun";
      hankerKategori = "Cepat Lelah";
    } else if (perubahanTren <= -1.2) {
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
// DATABASE ADAPTER (OTOMATIS FIREBASE RTDB / OFFLINE LOCALSTORAGE)
// =========================================================

const AppDB = (() => {
  const LOCAL_KEYS = {
    tokens: "krp_offline_tokens",
    results: "krp_offline_results"
  };

  let db = null;
  let onlineMode = false;

  if (!APP_CONFIG.FORCE_OFFLINE && typeof firebase !== "undefined") {
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(APP_CONFIG.FIREBASE);
      }
      db = firebase.database();
      onlineMode = true;
    } catch (err) {
      console.warn("Firebase gagal dimuat, beralih ke mode offline:", err);
      onlineMode = false;
    }
  }

  function readLocal(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}");
    } catch {
      return {};
    }
  }

  function writeLocal(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
  }

  return {
    isOnline() {
      return onlineMode;
    },

    // --- OPERASI TOKEN ---
    async saveToken(tokenCode, tokenData) {
      if (onlineMode) {
        return db.ref("tokens/" + tokenCode).set(tokenData);
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      all[tokenCode] = tokenData;
      writeLocal(LOCAL_KEYS.tokens, all);
    },

    async getToken(tokenCode) {
      if (onlineMode) {
        const snap = await db.ref("tokens/" + tokenCode).once("value");
        return snap.exists() ? snap.val() : null;
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      return all[tokenCode] || null;
    },

    async deleteToken(tokenCode) {
      if (onlineMode) {
        return db.ref("tokens/" + tokenCode).remove();
      }
      const all = readLocal(LOCAL_KEYS.tokens);
      delete all[tokenCode];
      writeLocal(LOCAL_KEYS.tokens, all);
    },

    listenTokens(callback) {
      if (onlineMode) {
        db.ref("tokens").on("value", (snap) => {
          callback(snap.val() || {});
        });
      } else {
        callback(readLocal(LOCAL_KEYS.tokens));
        window.addEventListener("storage", () => {
          callback(readLocal(LOCAL_KEYS.tokens));
        });
      }
    },

    // --- OPERASI HASIL TES ---
    async saveResult(resultData) {
      if (onlineMode) {
        return db.ref("results").push(resultData);
      }
      const all = readLocal(LOCAL_KEYS.results);
      const id = "local_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
      all[id] = resultData;
      writeLocal(LOCAL_KEYS.results, all);
    },

    listenResults(callback) {
      if (onlineMode) {
        db.ref("results").on("value", (snap) => {
          callback(snap.val() || {});
        });
      } else {
        callback(readLocal(LOCAL_KEYS.results));
        window.addEventListener("storage", () => {
          callback(readLocal(LOCAL_KEYS.results));
        });
      }
    },

    async clearAllResults() {
      if (onlineMode) {
        return db.ref("results").remove();
      }
      writeLocal(LOCAL_KEYS.results, {});
    },

    async clearExpiredTokens() {
      const now = Date.now();
      if (onlineMode) {
        const snap = await db.ref("tokens").once("value");
        const all = snap.val() || {};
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
          if (all[code].expiresAt <= now) delete all[code];
        });
        writeLocal(LOCAL_KEYS.tokens, all);
      }
    }
  };
})();