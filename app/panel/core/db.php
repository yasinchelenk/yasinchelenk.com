<?php

declare(strict_types=1);

/**
 * SQLite bağlantısı, kurulum ve sürümlü güncellemeler.
 * Yeni kurulumda schema.sql + seed.php çalışır; sonraki değişiklikler panel_migrations() listesine
 * yeni numarayla eklenir (mevcut numaralar asla değiştirilmez).
 */

const PANEL_SCHEMA_BASE = 100;

function panel_storage(string $file = ''): string
{
    // Command-line tools (tests) may work on a copy: PANEL_STORAGE=/tmp/x php bin/… — never honoured on the web
    $base = PHP_SAPI === 'cli' && getenv('PANEL_STORAGE') ? rtrim((string) getenv('PANEL_STORAGE'), '/\\') : dirname(__DIR__, 3) . '/storage';
    return $base . ($file === '' ? '' : '/' . ltrim($file, '/'));
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo) {
        return $pdo;
    }

    $file = panel_storage('panel.sqlite');
    $pdo = panel_connect($file);

    // Önceki sürümün (das tablolu) demo veritabanı: kenara alınır, yeni şema kurulur.
    if ($pdo->query("SELECT 1 FROM sqlite_master WHERE name = 'das'")->fetchColumn()) {
        $pdo = null;
        $old = panel_storage('panel-old-' . date('Ymd-His') . '.sqlite');
        rename($file, $old);
        foreach (['-wal', '-shm'] as $suffix) {
            if (is_file($file . $suffix)) {
                rename($file . $suffix, $old . $suffix);
            }
        }
        $pdo = panel_connect($file);
    }

    if (!$pdo->query("SELECT 1 FROM sqlite_master WHERE name = 'users'")->fetchColumn()) {
        $pdo->exec((string) file_get_contents(dirname(__DIR__) . '/schema.sql'));
        require_once dirname(__DIR__) . '/seed.php';
        seed_install($pdo);
        $pdo->exec('PRAGMA user_version = ' . PANEL_SCHEMA_BASE);
    }

    panel_migrate($pdo);

    return $pdo;
}

function panel_connect(string $file): PDO
{
    $pdo = new PDO('sqlite:' . $file, options: [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT            => 10,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');

    // SQL içinde Türkçe duyarsız arama: WHERE fold(name) LIKE ?
    $fold = fn($s) => $s === null ? null : tr_fold((string) $s);
    method_exists($pdo, 'createFunction') ? $pdo->createFunction('fold', $fold, 1) : $pdo->sqliteCreateFunction('fold', $fold, 1);

    return $pdo;
}

/** @return array<int, callable(PDO): void> */
function panel_migrations(): array
{
    require_once dirname(__DIR__) . '/seed.php';
    require_once dirname(__DIR__) . '/seed_tariffs.php';
    require_once dirname(__DIR__) . '/seed_petitions.php';

    return [
        101 => 'seed_tariffs',
        // İadenin kaynağına işlediği değişiklikler (status ok ↔ geri alma)
        102 => fn(PDO $pdo) => $pdo->exec('ALTER TABLE refunds ADD COLUMN yan_etki TEXT'),
        // Final DA ayarları (mevcut kurulumlara varsayılanlar)
        103 => function (PDO $pdo): void {
            $set = $pdo->prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
            foreach (array_filter(settings_defaults(), fn($k) => str_starts_with($k, 'da_') && $k !== 'da_cutoff', ARRAY_FILTER_USE_KEY) as $k => $v) {
                $set->execute([$k, $v]);
            }
        },
        104 => 'seed_petitions',
        // Chartering, Faz 1: gemi teknik bilgileri ve voyage estimate'ler (modules/chartering.php)
        105 => 'chartering_migrate_105',
        // Chartering, Faz 2: laytime hesapları ve tatil takvimi (Türkiye hazır)
        106 => 'chartering_migrate_106',
        // Chartering, Faz 3: piyasa verileri (Baltic, charter rate, period/route TC, bunker, notlar)
        107 => 'chartering_migrate_107',
        // Chartering ayrı sayfaya taşındı: kendi gemi profilleri, paneldeki Vessels'a bağ kalmadı
        108 => 'chartering_migrate_108',
        // Chartering, Faz 4: tonnage list, cargo order'lar, mesafe matrisi
        109 => 'chartering_migrate_109',
        // Chartering, Faz 5: Position Monitor (izleme listesi, AIS konum geçmişi, toplama kayıtları)
        110 => 'chartering_migrate_110',
        // Chartering, Faz 6: fixture'lar, post-fixture görevleri, TC hesapları, belge şablonları
        111 => 'chartering_migrate_111',
        // Chartering, Faz 7: liman veritabanı, kişiler, Knowledge Base tabloları
        112 => 'chartering_migrate_112',
        // Chartering · SOF sekmesi: SOF kayıtları, kullanıcı şablonları ve olay sözlüğü eklemeleri
        113 => 'chartering_migrate_113',
        // SOF ekleri (protesto mektupları, imzalı SOF taraması) — web kökünün dışında, storage/sof-files
        114 => 'chartering_migrate_114',
        // Market: endeks değerinin kaynaktan alındığı zaman (HandyBulk güncellemesi)
        115 => 'chartering_migrate_115',
        // Data Sources (HandyBulk): import log, review list, endeks değerlerinin kaynağı
        116 => 'chartering_migrate_116',
        // Data Sources (HandyBulk): bunker fiyatlarının kaynağı, ortalama satırı, Ports eşlemesi, ek yakıt türleri
        117 => 'chartering_migrate_117',
        // Data Sources (HandyBulk): charter / period / TC rate kaynakları, trip/period ayrımı, rota tablolarının haftası, bölge eşlemeleri
        118 => 'chartering_migrate_118',
        // Data Sources (HandyBulk): haftalık yorumlardaki fixture'lar ve Baltic rota değerleri (yalnızca sayılar)
        119 => 'chartering_migrate_119',
        // Data Sources (HandyBulk): haber günleri (tarih + sayı + link), dersler (başlık + link + kategori), terim–ders bağları, SF önerileri
        120 => 'chartering_migrate_120',
        // Tatil takvimleri: liman bazlı tatil, kaynak (BIMCO / elle / yerleşik TR / Nager.Date), ülke-yıl eşitleme kaydı
        121 => 'chartering_migrate_121',
        // Chartering · Fleet: gemilerin TC durumu (charterer, delivery, min/max redelivery, hire, next DD) ve sefer kayıtları
        122 => 'chartering_migrate_122',
        // Hesabın açıldığı yer: 'chartering' = Chartering Desk'ten kayıt (yalnızca ch-* sayfaları alabilir, paneli göremez)
        123 => fn(PDO $pdo) => $pdo->exec('ALTER TABLE users ADD COLUMN origin TEXT'),
        // Chartering · Ports: dünyanın en yoğun limanları (uğrak sayısı ve hacim notlarıyla); mevcut kayıtlara yalnızca not eklenir
        124 => 'chartering_migrate_124',
        // Chartering · Ports: World Port Index 2019 + bölge için UN/LOCODE (app/panel/data/ports_seed.csv); mevcut kayıtların yalnızca boş alanları dolar
        125 => 'chartering_migrate_125',
        // Chartering · Fleet: charter party addendum'ları (extension, yeni min/max redelivery, belirli tarihten itibaren yeni hire)
        126 => 'chartering_migrate_126',
        // Chartering · Voyage Estimator: estimate türü (voyage / TC relet / cargo relet)
        127 => 'chartering_migrate_127',
        // Chartering · Fleet: liman çağrıları, acenteler ve iletişim kaydı
        128 => 'chartering_migrate_128',
        // Chartering · Fixtures: taraflar, subjects bitişi, navlun / hire ödeme şartları, recap'ten laytime maddeleri,
        // B/L kontrolü, sertifikalar ve teklif–karşı teklif kaydı
        129 => 'chartering_migrate_129',
        // Chartering · Fleet: hire statement'lar (15/30 günlük dönemler, final statement) ve gemide statement ayarları
        130 => 'chartering_migrate_130',
        // Fleet · hire statements: takip başkasında (hs_off) ve sistem dışında yapılmış dönemler (hs_done_until);
        // mevcut gemilerde başlamış tüm dönemler yapıldı sayılır
        131 => 'chartering_migrate_131',
        // Chartering · Voyage Operations: seferler (Initial / Current, gerçekleşen kayıtlar) ve milestone'lar
        132 => 'chartering_migrate_132',
        // Chartering · Accounts: alacak / borç defteri (navlun, demurrage, despatch, hire, DA, bunker, brokeraj) ve tahsilatlar
        133 => 'chartering_migrate_133',
        // Position Monitor uyarıları: AIS ETA'nın önceki değeri ve değiştiği zaman
        134 => 'chartering_migrate_134',
        // Position Monitor: gemi olayları (ETA / ATA / NOR / ETB / ATB / ETC/S / ATS …), liman yerel saati veya UTC
        135 => 'chartering_migrate_135',
        // Fleet · hire statements: dönemlerin yeniden başladığı noktalar (off-hire, yeniden teslim, charterers’la anlaşılan kayma)
        136 => 'chartering_migrate_136',
        // Chartering · Fleet: noon / COSP / EOSP / port reports per vessel, CP speed & consumption warranty on the vessel
        137 => 'chartering_migrate_137',
        // Chartering · Fleet: owners' debit notes to charterers (EUAs, crew lashing / reefer bonus, C/V/E …) and the vessel's flag
        138 => 'chartering_migrate_138',
        // Chartering · Fleet · Port calls: pre-arrival checklist per call (country templates)
        139 => 'chartering_migrate_139',
        // Chartering · Fleet: open position of each vessel for the market (port, dates, spec line)
        140 => 'chartering_migrate_140',
        // Chartering · Follow-ups: mails waiting for our answer / action
        141 => 'chartering_migrate_141',
        // Chartering · Claims: claim / P&I case files with their timeline
        142 => 'chartering_migrate_142',
        // Chartering · Fleet: yes/no columns (hs_off, open_hide) INTEGER on fresh installs too, so Data transfer verifies
        143 => 'chartering_migrate_143',
    ];
}

function panel_migrate(PDO $pdo): void
{
    $version = (int) $pdo->query('PRAGMA user_version')->fetchColumn();
    foreach (panel_migrations() as $target => $fn) {
        if ($version >= $target) {
            continue;
        }
        $pdo->beginTransaction();
        try {
            $fn($pdo);
            $pdo->exec("PRAGMA user_version = {$target}");
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }
}

// ---------------------------------------------------------------- Sorgu yardımcıları

/** @param array<int|string, mixed> $params */
function q(string $sql, array $params = []): PDOStatement
{
    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    return $stmt;
}

/** @param array<int|string, mixed> $params */
function row(string $sql, array $params = []): ?array
{
    return q($sql, $params)->fetch() ?: null;
}

/** @param array<int|string, mixed> $params */
function rows(string $sql, array $params = []): array
{
    return q($sql, $params)->fetchAll();
}

/** @param array<int|string, mixed> $params */
function scalar(string $sql, array $params = []): mixed
{
    $v = q($sql, $params)->fetchColumn();

    return $v === false ? null : $v;
}

/** @param array<string, mixed> $data */
function insert(string $table, array $data): int
{
    $cols = array_keys($data);
    q(
        sprintf('INSERT INTO %s (%s) VALUES (%s)', $table, implode(', ', $cols), implode(', ', array_fill(0, count($cols), '?'))),
        array_values($data),
    );

    return (int) db()->lastInsertId();
}

/** @param array<string, mixed> $data */
function update(string $table, int|string $id, array $data, string $key = 'id'): void
{
    if (!$data) {
        return;
    }
    $sets = implode(', ', array_map(fn($c) => "{$c} = ?", array_keys($data)));
    q("UPDATE {$table} SET {$sets} WHERE {$key} = ?", [...array_values($data), $id]);
}

function setting(string $key, ?string $default = null): ?string
{
    $v = scalar('SELECT value FROM settings WHERE key = ?', [$key]);

    return $v === null ? $default : (string) $v;
}

function setting_set(string $key, ?string $value): void
{
    q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [$key, $value]);
}

function now(): string
{
    return date('Y-m-d H:i:s');
}

function today(): string
{
    return date('Y-m-d');
}

// ---------------------------------------------------------------- Metin ve sayı

/**
 * Kayıt büyük harfi: gemi, liman ve belge metinleri uluslararası yazılır (i/ı → I; MERIOS, KARADENIZ),
 * Ç Ş Ğ Ö Ü ve kullanıcının yazdığı İ korunur.
 */
function tr_upper(string $s): string
{
    return mb_strtoupper(strtr($s, ['i' => 'I', 'ı' => 'I']), 'UTF-8');
}

/** Karşılaştırma için katlama: büyük harf + Türkçe harfler ASCII'ye (İıi→I, Ş→S, Ğ→G, Ü→U, Ö→O, Ç→C). */
function tr_fold(?string $s): string
{
    $s = tr_upper(trim((string) $s));

    return strtr($s, ['İ' => 'I', 'Ş' => 'S', 'Ğ' => 'G', 'Ü' => 'U', 'Ö' => 'O', 'Ç' => 'C', 'Â' => 'A', 'Î' => 'I', 'Û' => 'U']);
}

/**
 * Esnek sayı okuma: "1.234,56", "1,234.56", "1234,5", "$ 1.000", "1000 USD" (spec 7.5).
 * Son ayraç ondalık sayılır; tek ayraç ve 1–2 haneli kuyruk ondalıktır, aksi hâlde binliktir.
 * $decimals: kuyruğun ondalık sayılacağı en fazla hane (miktarlarda 3).
 */
function parse_number(mixed $value, int $decimals = 2): ?float
{
    if ($value === null || $value === '') {
        return null;
    }
    if (is_int($value) || is_float($value)) {
        return (float) $value;
    }
    $s = preg_replace('/[^\d.,\-]/u', '', (string) $value);
    if ($s === '' || $s === '-' || !preg_match('/\d/', $s)) {
        return null;
    }
    $neg = str_starts_with($s, '-');
    $s = ltrim($s, '-');
    $lastDot = strrpos($s, '.');
    $lastComma = strrpos($s, ',');
    if ($lastDot !== false && $lastComma !== false) {
        $dec = max($lastDot, $lastComma);
        $int = preg_replace('/[.,]/', '', substr($s, 0, $dec));
        $s = $int . '.' . substr($s, $dec + 1);
    } elseif ($lastDot !== false || $lastComma !== false) {
        $sep = $lastDot !== false ? '.' : ',';
        $parts = explode($sep, $s);
        $tail = end($parts);
        // Miktar/fiyatta (decimals > 2) virgül her zaman ondalıktır: "2,1500" → 2.15; "1.200" → 1200
        if (count($parts) === 2 && ($decimals > 2 ? ($sep === ',' || strlen($tail) <= 2) : strlen($tail) <= $decimals)) {
            $s = $parts[0] . '.' . $tail;
        } else {
            $s = implode('', $parts);
        }
    }

    return $neg ? -(float) $s : (float) $s;
}
