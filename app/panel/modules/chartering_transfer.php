<?php

declare(strict_types=1);

/**
 * CHARTERING · Data transfer: bir kurulumun bütün Chartering verisini başka bir kuruluma taşır
 * (yasinchelenk.com/chartering → poseidon.oscchartering.com/chartering gibi).
 *
 * Taşınanlar: bütün ch_* tabloları (kullanılmayan ch_vessel_specs hariç), ch_ ile başlayan ayarlar (SOF anteti, logo,
 * varsayılan SOF şablonu, AIS sağlayıcısı, HandyBulk ayarları …), Chartering bölümlerinin History kayıtları ve hücre
 * notları, storage/sof-files (SOF ekleri, antet logosu). Operasyon panelinin verisi, kullanıcılar, oturumlar ve
 * canlı akış taşınmaz.
 *
 * Dosya: gzip'li NDJSON — meta, tablo başına sütunlar + 500'lük satır blokları, ayarlar, History, notlar, dosyalar
 * (base64), en sonda her tablonun satır sayısı ve SHA-256 özeti. Hedef dosyayı önce baştan sona okuyup özetleri
 * doğrular (önizleme), onaylanınca kendi veritabanını yedekler, tek işlemde Chartering verisini siler / yazar ve her
 * tabloyu veritabanından yeniden okuyup özetle karşılaştırır; tek bir fark bile işlemi geri alır.
 *
 * Aktarım yolları: (1) kaynakta yönetici "transfer code" üretir (30 dk, tek kullanımlık), hedef sunucu kaynaktan
 * kodla çeker (sunucudan sunucuya, tarayıcı dosyayı hiç görmez); (2) kaynakta dosyayı indir, hedefte yükle.
 */

const CH_TRANSFER_FORMAT = 1;
/** Taşınmayan ch_ tabloları: ch_vessel_specs migration 108'den beri okunmuyor; ch_holidays_new migration 121'in ara tablosu */
const CH_TRANSFER_SKIP = ['ch_vessel_specs', 'ch_holidays_new'];
const CH_TRANSFER_CODE_TTL = 1800;
const CH_TRANSFER_CHUNK = 500;
const CH_TRANSFER_JSON = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

function module_routes_chartering_transfer(): void
{
    route('GET', '/api/chartering/transfer', 'ch_transfer_status', 'admin');
    route('POST', '/api/chartering/transfer/code', 'ch_transfer_code_new', 'admin');
    route('DELETE', '/api/chartering/transfer/code', 'ch_transfer_code_clear', 'admin');
    route('GET', '/api/chartering/transfer/download', 'ch_transfer_download', 'admin');
    // Sunucudan sunucuya: oturum yok, X-Transfer-Code başlığıyla (kodun yalnızca SHA-256'sı saklanır)
    route('POST', '/api/chartering/transfer/export', 'ch_transfer_export_by_code', null);
    route('POST', '/api/chartering/transfer/pull', 'ch_transfer_pull', 'admin');
    route('POST', '/api/chartering/transfer/upload', 'ch_transfer_upload', 'admin');
    route('POST', '/api/chartering/transfer/apply', 'ch_transfer_apply', 'admin');
    route('DELETE', '/api/chartering/transfer/incoming', 'ch_transfer_discard', 'admin');
}

// ---------------------------------------------------------------- Ortak

/** @return list<string> taşınan tablolar */
function ch_transfer_tables(?PDO $pdo = null): array
{
    $pdo ??= db();
    $names = $pdo->query("SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 3) = 'ch_' ORDER BY name")->fetchAll(PDO::FETCH_COLUMN);

    return array_values(array_diff($names, CH_TRANSFER_SKIP));
}

/** @return list<string> */
function ch_transfer_columns(string $table, ?PDO $pdo = null): array
{
    return array_column(($pdo ?? db())->query('PRAGMA table_info(' . ch_transfer_ident($table) . ')')->fetchAll(PDO::FETCH_ASSOC), 'name');
}

function ch_transfer_ident(string $name): string
{
    preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name) || throw new RuntimeException("Geçersiz ad: {$name}");

    return '"' . $name . '"';
}

/** Chartering bölümü mü? (History ve hücre notları için; sayfası ch- ile başlayan kayıt türleri) */
function ch_transfer_is_ch_entity(string $entity): bool
{
    return str_starts_with((string) entity_page($entity), 'ch-');
}

/** @return list<string> bu veritabanında History / notlarda geçen Chartering bölümleri */
function ch_transfer_entities(string $table): array
{
    return array_values(array_filter(array_column(rows("SELECT DISTINCT entity FROM {$table}"), 'entity'), fn($e) => ch_transfer_is_ch_entity((string) $e)));
}

/** UTF-8 olmayan metin (BLOB) JSON'a base64 olarak girer */
function ch_transfer_enc(mixed $v): mixed
{
    return is_string($v) && !mb_check_encoding($v, 'UTF-8') ? ['b64' => base64_encode($v)] : $v;
}

function ch_transfer_dec(mixed $v): mixed
{
    return is_array($v) ? base64_decode((string) ($v['b64'] ?? ''), true) : $v;
}

/** Satırın özete giren biçimi — kaynakta ve hedefte aynı */
function ch_transfer_row_line(array $row): string
{
    return json_encode(array_map('ch_transfer_enc', array_values($row)), CH_TRANSFER_JSON) . "\n";
}

/** SQL değişmezi: değerin saklama sınıfı (INTEGER / REAL / TEXT / BLOB / NULL) kaynaktakiyle aynı kalır */
function ch_transfer_literal(PDO $pdo, mixed $v): string
{
    return match (true) {
        $v === null => 'NULL',
        is_bool($v) => $v ? '1' : '0',
        is_int($v) => (string) $v,
        is_float($v) => is_finite($v) ? json_encode($v, JSON_PRESERVE_ZERO_FRACTION) : 'NULL',
        is_string($v) && !mb_check_encoding($v, 'UTF-8') => "X'" . bin2hex($v) . "'",
        default => $pdo->quote((string) $v),
    };
}

function ch_transfer_dir(): string
{
    $dir = panel_storage('transfer');
    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
        file_put_contents($dir . '/.htaccess', "Require all denied\n");
    }
    // Yarım kalmış / unutulmuş dosyalar bir günden sonra silinir
    foreach (glob($dir . '/*.gz') ?: [] as $old) {
        if (filemtime($old) < time() - 86400) {
            @unlink($old);
        }
    }

    return $dir;
}

/** @return array<string, int> tablo başına satır sayısı */
function ch_transfer_local_counts(): array
{
    $out = [];
    foreach (ch_transfer_tables() as $t) {
        $out[$t] = (int) scalar('SELECT COUNT(*) FROM ' . ch_transfer_ident($t));
    }

    return $out;
}

function ch_transfer_settings_where(): string
{
    return "substr(key, 1, 3) = 'ch_' AND substr(key, 1, 12) <> 'ch_transfer_'";
}

// ---------------------------------------------------------------- Dışa aktarma (kaynak)

/** Bütün Chartering verisini $file'a yazar; özet döner */
function ch_transfer_build(string $file): array
{
    @set_time_limit(0);
    $pdo = db();
    $gz = gzopen($file, 'wb6') ?: throw new RuntimeException('Dışa aktarma dosyası açılamadı.');
    $write = function (array $o) use ($gz): void {
        $line = json_encode($o, CH_TRANSFER_JSON);
        if ($line === false || gzwrite($gz, $line . "\n") === false) {
            throw new RuntimeException('Dışa aktarma yazılamadı: ' . json_last_error_msg());
        }
    };
    $tables = ch_transfer_tables();
    $write(['t' => 'meta', 'format' => CH_TRANSFER_FORMAT, 'site' => (string) config('site.url'), 'mode' => chartering_instance() ? 'chartering' : 'full',
        'schema' => (int) $pdo->query('PRAGMA user_version')->fetchColumn(), 'created_at' => now(), 'tables' => $tables]);

    $summary = ['tables' => [], 'settings' => 0, 'gecmis' => 0, 'notes' => 0, 'files' => 0, 'bytes' => 0];
    // Tutarlı bir anlık görüntü: okuma işlemi süresince başka yazmalar görünmez
    $pdo->beginTransaction();
    try {
        foreach ($tables as $t) {
            $cols = ch_transfer_columns($t);
            $write(['t' => 'table', 'name' => $t, 'columns' => $cols]);
            $hash = hash_init('sha256');
            $n = 0;
            $chunk = [];
            $stmt = $pdo->query('SELECT ' . implode(', ', array_map('ch_transfer_ident', $cols)) . ' FROM ' . ch_transfer_ident($t) . ' ORDER BY rowid');
            while (($r = $stmt->fetch(PDO::FETCH_NUM)) !== false) {
                hash_update($hash, ch_transfer_row_line($r));
                $chunk[] = array_map('ch_transfer_enc', $r);
                $n++;
                if (count($chunk) >= CH_TRANSFER_CHUNK) {
                    $write(['t' => 'rows', 'name' => $t, 'rows' => $chunk]);
                    $chunk = [];
                }
            }
            if ($chunk) {
                $write(['t' => 'rows', 'name' => $t, 'rows' => $chunk]);
            }
            $summary['tables'][$t] = ['rows' => $n, 'sha' => hash_final($hash)];
        }

        $settings = $pdo->query('SELECT key, value FROM settings WHERE ' . ch_transfer_settings_where() . ' ORDER BY key')->fetchAll(PDO::FETCH_NUM);
        $write(['t' => 'settings', 'rows' => array_map(fn($r) => array_map('ch_transfer_enc', $r), $settings)]);
        $summary['settings'] = count($settings);

        // History ve hücre notları: kimlik (id) ve History'de kişi kimliği (actor) taşınmaz — hedefte yeni id, ad aynı
        foreach (['gecmis' => 'gecmis', 'cell_notes' => 'notes'] as $table => $key) {
            $cols = array_values(array_diff(ch_transfer_columns($table), ['id', 'actor']));
            $entities = ch_transfer_entities($table);
            $hash = hash_init('sha256');
            $n = 0;
            $write(['t' => $key . '_columns', 'columns' => $cols]);
            if ($entities) {
                $in = implode(',', array_map(fn($e) => $pdo->quote((string) $e), $entities));
                $stmt = $pdo->query('SELECT ' . implode(', ', array_map('ch_transfer_ident', $cols)) . " FROM {$table} WHERE entity IN ({$in}) ORDER BY id");
                $chunk = [];
                while (($r = $stmt->fetch(PDO::FETCH_NUM)) !== false) {
                    hash_update($hash, ch_transfer_row_line($r));
                    $chunk[] = array_map('ch_transfer_enc', $r);
                    $n++;
                    if (count($chunk) >= CH_TRANSFER_CHUNK) {
                        $write(['t' => $key, 'rows' => $chunk]);
                        $chunk = [];
                    }
                }
                if ($chunk) {
                    $write(['t' => $key, 'rows' => $chunk]);
                }
            }
            $summary[$key] = $n;
            $summary[$key . '_sha'] = hash_final($hash);
        }
    } finally {
        $pdo->rollBack();
    }

    // SOF ekleri ve antet logosu
    $dir = panel_storage('sof-files');
    $files = is_dir($dir) ? array_values(array_filter(scandir($dir) ?: [], fn($f) => $f[0] !== '.' && is_file("{$dir}/{$f}"))) : [];
    sort($files);
    foreach ($files as $f) {
        $data = (string) file_get_contents("{$dir}/{$f}");
        $write(['t' => 'file', 'name' => $f, 'size' => strlen($data), 'sha' => hash('sha256', $data), 'data' => base64_encode($data)]);
        $summary['files']++;
        $summary['bytes'] += strlen($data);
    }

    $write(['t' => 'end', 'summary' => $summary]);
    gzclose($gz);

    return $summary;
}

function ch_transfer_send(string $file, string $reason): never
{
    $tmp = ch_transfer_dir() . '/out-' . bin2hex(random_bytes(8)) . '.ndjson.gz';
    try {
        $summary = ch_transfer_build($tmp);
    } catch (Throwable $e) {
        @unlink($tmp);
        error_log((string) $e);
        api_error('Dışa aktarma hazırlanamadı: ' . $e->getMessage(), 500);
    }
    setting_set('ch_transfer_last_export', json_encode(['at' => now(), 'via' => $reason, 'rows' => array_sum(array_column($summary['tables'], 'rows')),
        'files' => $summary['files']], CH_TRANSFER_JSON));
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    header('Content-Type: application/gzip');
    header('Content-Length: ' . filesize($tmp));
    header('Content-Disposition: attachment; filename="' . $file . '"');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, no-store');
    readfile($tmp);
    @unlink($tmp);
    exit;
}

function ch_transfer_file_name(): string
{
    return 'chartering-' . (site_host() ?: 'desk') . '-' . date('Ymd-Hi') . '.ndjson.gz';
}

function ch_transfer_download(): never
{
    ch_transfer_send(ch_transfer_file_name(), 'download');
}

function ch_transfer_code_new(): never
{
    // 4'lü gruplar, karışan harfler yok (0/O, 1/I/L)
    $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    $raw = '';
    for ($i = 0; $i < 24; $i++) {
        $raw .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    $code = implode('-', str_split($raw, 4));
    setting_set('ch_transfer_code', hash('sha256', $raw));
    setting_set('ch_transfer_code_until', (string) (time() + CH_TRANSFER_CODE_TTL));
    json_response(['code' => $code, 'until' => date('Y-m-d H:i:s', time() + CH_TRANSFER_CODE_TTL), 'site' => (string) config('site.url')]);
}

function ch_transfer_code_clear(): never
{
    setting_set('ch_transfer_code', null);
    setting_set('ch_transfer_code_until', null);
    json_response(['ok' => true]);
}

function ch_transfer_code_normalize(string $code): string
{
    return preg_replace('/[^A-Z0-9]/', '', strtoupper($code)) ?? '';
}

function ch_transfer_export_by_code(): never
{
    $stored = (string) setting('ch_transfer_code', '');
    $until = (int) setting('ch_transfer_code_until', '0');
    $given = ch_transfer_code_normalize((string) ($_SERVER['HTTP_X_TRANSFER_CODE'] ?? ''));
    if ($stored === '' || $given === '' || !hash_equals($stored, hash('sha256', $given))) {
        usleep(random_int(300000, 800000));
        api_error('Transfer code is wrong or was already used. Create a new code on the source desk.', 403);
    }
    if ($until < time()) {
        api_error('Transfer code expired. Create a new code on the source desk.', 403);
    }
    // Tek kullanımlık
    setting_set('ch_transfer_code', null);
    setting_set('ch_transfer_code_until', null);
    ch_transfer_send(ch_transfer_file_name(), 'code · ' . client_ip());
}

// ---------------------------------------------------------------- Okuma ve doğrulama (hedef)

/**
 * Dosyayı baştan sona okur; $sink her öğeyi alır (null: yalnızca doğrulama). Satır blokları kendi özetiyle
 * karşılaştırılır — dosya eksik / bozuksa veya özet tutmuyorsa hata.
 * @return array{meta: array, summary: array, columns: array<string, list<string>>}
 */
function ch_transfer_read(string $file, ?callable $sink = null): array
{
    $gz = @gzopen($file, 'rb') ?: throw new RuntimeException('Dosya açılamadı.');
    $meta = null;
    $summary = null;
    $columns = [];
    $hashes = [];
    $counts = [];
    $extra = ['gecmis' => null, 'notes' => null];
    $extraCols = [];
    $files = 0;
    $lineNo = 0;
    try {
        while (($line = gzgets($gz)) !== false) {
            $lineNo++;
            if (trim($line) === '') {
                continue;
            }
            $o = json_decode($line, true);
            if (!is_array($o) || !isset($o['t'])) {
                throw new RuntimeException("Dosya bozuk (satır {$lineNo}).");
            }
            if ($summary !== null) {
                throw new RuntimeException('Dosyanın sonundan sonra veri var.');
            }
            switch ($o['t']) {
                case 'meta':
                    if (($o['format'] ?? null) !== CH_TRANSFER_FORMAT) {
                        throw new RuntimeException('Bu dosya başka bir sürümün biçiminde; iki sitede de kodu güncelleyin.');
                    }
                    $meta = $o;
                    break;
                case 'table':
                    $meta ?? throw new RuntimeException('Dosyanın başı eksik.');
                    $columns[$o['name']] = $o['columns'];
                    $hashes[$o['name']] = hash_init('sha256');
                    $counts[$o['name']] = 0;
                    break;
                case 'rows':
                    $name = (string) $o['name'];
                    isset($columns[$name]) || throw new RuntimeException("Sütunları bilinmeyen tablo: {$name}");
                    foreach ($o['rows'] as $i => $r) {
                        $r = array_map('ch_transfer_dec', $r);
                        if (count($r) !== count($columns[$name])) {
                            throw new RuntimeException("{$name}: sütun sayısı tutmuyor.");
                        }
                        hash_update($hashes[$name], ch_transfer_row_line($r));
                        $o['rows'][$i] = $r;
                    }
                    $counts[$name] += count($o['rows']);
                    break;
                case 'gecmis_columns':
                case 'notes_columns':
                    $k = substr($o['t'], 0, -8);
                    $extraCols[$k] = $o['columns'];
                    $extra[$k] = ['n' => 0, 'hash' => hash_init('sha256')];
                    break;
                case 'gecmis':
                case 'notes':
                    $k = $o['t'];
                    $extra[$k] ?? throw new RuntimeException('Dosya bozuk (History / notlar).');
                    foreach ($o['rows'] as $i => $r) {
                        $r = array_map('ch_transfer_dec', $r);
                        hash_update($extra[$k]['hash'], ch_transfer_row_line($r));
                        $o['rows'][$i] = $r;
                    }
                    $extra[$k]['n'] += count($o['rows']);
                    break;
                case 'file':
                    $data = base64_decode((string) $o['data'], true);
                    if ($data === false || strlen($data) !== (int) $o['size'] || hash('sha256', $data) !== $o['sha']) {
                        throw new RuntimeException("Dosya bozuk: {$o['name']}");
                    }
                    $o['data'] = $data;
                    $files++;
                    break;
                case 'settings':
                    $o['rows'] = array_map(fn($r) => array_map('ch_transfer_dec', $r), $o['rows']);
                    break;
                case 'end':
                    $summary = $o['summary'];
                    break;
                default:
                    throw new RuntimeException("Bilinmeyen kayıt: {$o['t']}");
            }
            if ($sink && !in_array($o['t'], ['meta', 'end'], true)) {
                $sink($o, $columns, $extraCols);
            }
        }
    } finally {
        gzclose($gz);
    }
    $meta ?? throw new RuntimeException('Dosya boş ya da export dosyası değil.');
    $summary ?? throw new RuntimeException('Dosya yarım kalmış (sonu yok). Aktarımı tekrarlayın.');
    foreach ($summary['tables'] as $t => $s) {
        if (!isset($counts[$t]) || $counts[$t] !== $s['rows'] || hash_final($hashes[$t]) !== $s['sha']) {
            throw new RuntimeException("Dosyadaki {$t} verisi özetiyle tutmuyor (eksik veya bozuk).");
        }
    }
    foreach (['gecmis', 'notes'] as $k) {
        if ($extra[$k] === null || $extra[$k]['n'] !== $summary[$k] || hash_final($extra[$k]['hash']) !== $summary[$k . '_sha']) {
            throw new RuntimeException('Dosyadaki ' . ($k === 'gecmis' ? 'History' : 'not') . ' kayıtları özetiyle tutmuyor.');
        }
    }
    if ($files !== $summary['files']) {
        throw new RuntimeException('Dosyadaki ek sayısı özetiyle tutmuyor.');
    }

    return ['meta' => $meta, 'summary' => $summary, 'columns' => $columns, 'extraCols' => $extraCols];
}

/** Önizleme: dosya doğrulanır, buradaki verilerle karşılaştırılır; uyumsuzluk varsa 'blockers' */
function ch_transfer_preview(string $id): array
{
    $file = ch_transfer_incoming_path($id);
    $r = ch_transfer_read($file);
    $local = ch_transfer_local_counts();
    $blockers = [];
    $warnings = [];
    $tables = [];
    foreach ($r['summary']['tables'] as $t => $s) {
        $row = ['name' => $t, 'source' => $s['rows'], 'target' => $local[$t] ?? null];
        if (!array_key_exists($t, $local)) {
            $s['rows'] > 0 ? $blockers[] = "{$t}: bu sitede yok — önce bu sitenin kodunu güncelleyin." : $warnings[] = "{$t}: bu sitede yok (kaynakta da boş, atlanır).";
        } else {
            $missing = array_diff($r['columns'][$t], ch_transfer_columns($t));
            if ($missing) {
                $blockers[] = "{$t}: bu sitede olmayan sütunlar (" . implode(', ', $missing) . ') — önce bu sitenin kodunu güncelleyin.';
            }
        }
        $tables[] = $row;
    }
    foreach ($local as $t => $n) {
        if (!isset($r['summary']['tables'][$t]) && $n > 0) {
            $warnings[] = "{$t}: kaynakta yok; buradaki {$n} kayıt olduğu gibi kalır.";
        }
    }
    $schema = (int) db()->query('PRAGMA user_version')->fetchColumn();
    if ($r['meta']['schema'] !== $schema) {
        $warnings[] = "Veritabanı sürümleri farklı (kaynak {$r['meta']['schema']}, burası {$schema}). İki sitede de son kodu yayınlamak en güvenlisi.";
    }
    if (rtrim((string) $r['meta']['site'], '/') === rtrim((string) config('site.url'), '/')) {
        $warnings[] = 'Dosya bu sitenin kendi verisi (' . $r['meta']['site'] . ').';
    }

    return [
        'id' => $id, 'source' => $r['meta']['site'], 'created_at' => $r['meta']['created_at'], 'schema' => $r['meta']['schema'], 'here' => (string) config('site.url'),
        'tables' => $tables, 'settings' => $r['summary']['settings'], 'gecmis' => $r['summary']['gecmis'], 'notes' => $r['summary']['notes'],
        'files' => $r['summary']['files'], 'bytes' => $r['summary']['bytes'], 'size' => filesize($file),
        'herenow' => ['gecmis' => ch_transfer_count_entities('gecmis'), 'notes' => ch_transfer_count_entities('cell_notes'), 'settings' => (int) scalar('SELECT COUNT(*) FROM settings WHERE ' . ch_transfer_settings_where())],
        'blockers' => $blockers, 'warnings' => $warnings,
    ];
}

function ch_transfer_count_entities(string $table): int
{
    $e = ch_transfer_entities($table);

    return $e ? (int) scalar("SELECT COUNT(*) FROM {$table} WHERE entity IN (" . implode(',', array_fill(0, count($e), '?')) . ')', $e) : 0;
}

function ch_transfer_incoming_path(string $id): string
{
    preg_match('/^[a-f0-9]{16}$/', $id) || api_error('Geçersiz aktarım.', 404);
    $file = ch_transfer_dir() . "/in-{$id}.ndjson.gz";
    is_file($file) || api_error('Aktarım dosyası bulunamadı (süresi geçmiş olabilir). Yeniden çekin.', 404);

    return $file;
}

function ch_transfer_preview_response(string $id): never
{
    try {
        json_response(ch_transfer_preview($id));
    } catch (RuntimeException $e) {
        @unlink(ch_transfer_incoming_path($id));
        api_error($e->getMessage());
    }
}

function ch_transfer_pull(array $p, array $in): never
{
    @set_time_limit(0);
    $url = trim((string) ($in['url'] ?? ''));
    if ($url !== '' && !preg_match('#^https?://#i', $url)) {
        $url = 'https://' . $url;
    }
    $parts = parse_url($url) ?: [];
    $host = strtolower((string) ($parts['host'] ?? ''));
    $scheme = strtolower((string) ($parts['scheme'] ?? ''));
    $local = in_array($host, ['localhost', '127.0.0.1', '::1'], true);
    if ($host === '' || !($scheme === 'https' || ($scheme === 'http' && $local))) {
        api_error('Kaynak adresi https:// ile başlamalı, ör. https://yasinchelenk.com');
    }
    $here = parse_url((string) config('site.url')) ?: [];
    if ($host === strtolower((string) ($here['host'] ?? '')) && ($parts['port'] ?? null) === ($here['port'] ?? null)) {
        api_error('Kaynak bu sitenin kendisi. Verinin alınacağı siteyi yazın.');
    }
    $code = ch_transfer_code_normalize((string) ($in['code'] ?? ''));
    strlen($code) === 24 || api_error('Transfer code 24 karakter olmalı (XXXX-XXXX-XXXX-XXXX-XXXX-XXXX).');
    function_exists('curl_init') || api_error('Bu sunucuda PHP curl eklentisi yok; dosya indirip yükleme yolunu kullanın.');

    $endpoint = $scheme . '://' . $host . (isset($parts['port']) ? ':' . (int) $parts['port'] : '') . '/api/chartering/transfer/export';
    $id = bin2hex(random_bytes(8));
    $file = ch_transfer_dir() . "/in-{$id}.ndjson.gz";
    $fh = fopen($file, 'wb') ?: api_error('Geçici dosya açılamadı.', 500);
    $ch = curl_init($endpoint);
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_POSTFIELDS => '', CURLOPT_FILE => $fh, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_TIMEOUT => 900,
        CURLOPT_HTTPHEADER => ['X-Transfer-Code: ' . $code, 'Accept: application/gzip, application/json'],
        CURLOPT_USERAGENT => 'ChartDesk-Transfer/1.0 (+' . desk_url() . ')',
    ]);
    $ok = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $type = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    $location = (string) curl_getinfo($ch, CURLINFO_REDIRECT_URL);
    $err = curl_error($ch);
    curl_close($ch);
    fclose($fh);

    if ($ok === false || $status !== 200 || !str_contains($type, 'gzip')) {
        $body = (string) @file_get_contents($file, false, null, 0, 4000);
        @unlink($file);
        $msg = is_array($j = json_decode($body, true)) && isset($j['error']) ? $j['error'] : '';
        api_error(match (true) {
            $ok === false => "Kaynağa ulaşılamadı: {$err}",
            $status >= 300 && $status < 400 => "Kaynak başka adrese yönlendiriyor ({$location}). Adresi o şekilde yazın.",
            $status === 404 => 'Kaynakta aktarım aracı yok: önce kaynak sitenin kodunu güncelleyin.',
            $msg !== '' => "Kaynak: {$msg}",
            default => "Kaynak beklenmeyen yanıt verdi (HTTP {$status}).",
        });
    }
    ch_transfer_preview_response($id);
}

function ch_transfer_upload(): never
{
    $f = $_FILES['file'] ?? null;
    if (!is_array($f) || $f['error'] !== UPLOAD_ERR_OK) {
        $err = is_array($f) ? (int) $f['error'] : UPLOAD_ERR_NO_FILE;
        api_error(in_array($err, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
            ? 'Dosya bu sunucunun yükleme sınırını aşıyor (upload_max_filesize = ' . ini_get('upload_max_filesize') . '). Transfer code ile çekmeyi kullanın.'
            : 'Dosya yüklenemedi.');
    }
    $id = bin2hex(random_bytes(8));
    move_uploaded_file($f['tmp_name'], ch_transfer_dir() . "/in-{$id}.ndjson.gz") || api_error('Dosya kaydedilemedi.', 500);
    ch_transfer_preview_response($id);
}

function ch_transfer_discard(array $p, array $in): never
{
    $id = (string) ($in['id'] ?? '');
    if (preg_match('/^[a-f0-9]{16}$/', $id)) {
        @unlink(ch_transfer_dir() . "/in-{$id}.ndjson.gz");
    }
    json_response(['ok' => true]);
}

// ---------------------------------------------------------------- İçe aktarma (hedef)

/**
 * Chartering verisini dosyadakiyle değiştirir. Tek işlem: önce siler, sonra yazar, sonra her tabloyu veritabanından
 * okuyup özetle karşılaştırır ve yabancı anahtar kontrolü yapar; bir sorun çıkarsa hiçbir şey değişmez.
 * @return array rapor
 */
function ch_transfer_import(string $file, bool $backup = true): array
{
    @set_time_limit(0);
    ignore_user_abort(true);
    $pre = ch_transfer_read($file);   // önce baştan sona doğrula
    $pdo = db();
    $localTables = ch_transfer_tables();
    foreach ($pre['summary']['tables'] as $t => $s) {
        if (!in_array($t, $localTables, true)) {
            if ($s['rows'] > 0) {
                throw new RuntimeException("{$t}: bu sitede yok — önce kodu güncelleyin.");
            }
            continue;
        }
        if ($missing = array_diff($pre['columns'][$t], ch_transfer_columns($t))) {
            throw new RuntimeException("{$t}: bu sitede olmayan sütunlar (" . implode(', ', $missing) . ').');
        }
    }
    $backupFile = $backup ? basename(backup_now()) : null;

    $tables = array_values(array_filter(array_keys($pre['summary']['tables']), fn($t) => in_array($t, $localTables, true)));
    $users = [];
    foreach (rows('SELECT id, name FROM users ORDER BY id') as $u) {
        $users[$u['name']] ??= (int) $u['id'];
    }
    $sofDir = panel_storage('sof-files');
    if (!is_dir($sofDir)) {
        mkdir($sofDir, 0775, true);
    }
    $files = ['written' => 0, 'same' => 0];

    $pdo->exec('PRAGMA foreign_keys = OFF');
    $pdo->beginTransaction();
    try {
        foreach ($tables as $t) {
            $pdo->exec('DELETE FROM ' . ch_transfer_ident($t));
        }
        $pdo->exec('DELETE FROM settings WHERE ' . ch_transfer_settings_where());
        foreach (['gecmis', 'cell_notes'] as $table) {
            if ($e = ch_transfer_entities($table)) {
                $pdo->exec("DELETE FROM {$table} WHERE entity IN (" . implode(',', array_map(fn($x) => $pdo->quote((string) $x), $e)) . ')');
            }
        }
        // Yeni History / not satırları bunlardan sonra gelir (silmeden sonra okunur: yeni id = en büyük + 1)
        $maxIds = ['gecmis' => (int) $pdo->query('SELECT COALESCE(MAX(id), 0) FROM gecmis')->fetchColumn(),
            'cell_notes' => (int) $pdo->query('SELECT COALESCE(MAX(id), 0) FROM cell_notes')->fetchColumn()];

        $insert = function (string $table, array $cols, array $rows) use ($pdo): void {
            foreach (array_chunk($rows, 100) as $chunk) {
                $values = implode(",\n", array_map(fn($r) => '(' . implode(', ', array_map(fn($v) => ch_transfer_literal($pdo, $v), $r)) . ')', $chunk));
                $pdo->exec('INSERT INTO ' . ch_transfer_ident($table) . ' (' . implode(', ', array_map('ch_transfer_ident', $cols)) . ") VALUES\n" . $values);
            }
        };

        ch_transfer_read($file, function (array $o, array $columns, array $extraCols) use ($insert, $tables, $users, $sofDir, &$files, $pdo): void {
            switch ($o['t']) {
                case 'rows':
                    if (in_array($o['name'], $tables, true)) {
                        $insert($o['name'], $columns[$o['name']], $o['rows']);
                    }
                    break;
                case 'settings':
                    foreach ($o['rows'] as [$k, $v]) {
                        $pdo->prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')->execute([$k, $v]);
                    }
                    break;
                case 'gecmis':
                    $cols = $extraCols['gecmis'];
                    $ai = array_search('actor_name', $cols, true);
                    $rows = array_map(fn($r) => [...$r, $ai === false ? null : ($users[$r[$ai]] ?? null)], $o['rows']);
                    $insert('gecmis', [...$cols, 'actor'], $rows);
                    break;
                case 'notes':
                    $insert('cell_notes', $extraCols['notes'], $o['rows']);
                    break;
                case 'file':
                    $name = basename((string) $o['name']);
                    $path = "{$sofDir}/{$name}";
                    if (is_file($path) && hash_file('sha256', $path) === $o['sha']) {
                        $files['same']++;
                        break;
                    }
                    if (file_put_contents($path, $o['data']) !== strlen($o['data']) || hash_file('sha256', $path) !== $o['sha']) {
                        throw new RuntimeException("Ek dosya yazılamadı: {$name}");
                    }
                    $files['written']++;
                    break;
            }
        });

        // Doğrulama: her tablo veritabanından yeniden okunur
        $report = [];
        foreach ($tables as $t) {
            $cols = $pre['columns'][$t];
            $hash = hash_init('sha256');
            $n = 0;
            $stmt = $pdo->query('SELECT ' . implode(', ', array_map('ch_transfer_ident', $cols)) . ' FROM ' . ch_transfer_ident($t) . ' ORDER BY rowid');
            while (($r = $stmt->fetch(PDO::FETCH_NUM)) !== false) {
                hash_update($hash, ch_transfer_row_line($r));
                $n++;
            }
            $want = $pre['summary']['tables'][$t];
            $ok = $n === $want['rows'] && hash_final($hash) === $want['sha'];
            $report[] = ['name' => $t, 'source' => $want['rows'], 'imported' => $n, 'ok' => $ok];
            if (!$ok) {
                throw new RuntimeException("Doğrulama tutmadı: {$t} (kaynak {$want['rows']}, yazılan {$n}). Hiçbir şey değiştirilmedi.");
            }
        }
        foreach (['gecmis' => 'gecmis', 'cell_notes' => 'notes'] as $table => $key) {
            $cols = $pre['extraCols'][$key];
            $hash = hash_init('sha256');
            $n = 0;
            $stmt = $pdo->query('SELECT ' . implode(', ', array_map('ch_transfer_ident', $cols)) . " FROM {$table} WHERE id > {$maxIds[$table]} ORDER BY id");
            while (($r = $stmt->fetch(PDO::FETCH_NUM)) !== false) {
                hash_update($hash, ch_transfer_row_line($r));
                $n++;
            }
            if ($n !== $pre['summary'][$key] || hash_final($hash) !== $pre['summary'][$key . '_sha']) {
                throw new RuntimeException('Doğrulama tutmadı: ' . ($key === 'gecmis' ? 'History' : 'hücre notları') . '. Hiçbir şey değiştirilmedi.');
            }
        }
        $settingsNow = (int) scalar('SELECT COUNT(*) FROM settings WHERE ' . ch_transfer_settings_where());
        if ($settingsNow !== $pre['summary']['settings']) {
            throw new RuntimeException('Doğrulama tutmadı: ayarlar. Hiçbir şey değiştirilmedi.');
        }

        // Operasyon panelindeki gemilere eski bağlar (migration 108'den beri hep boş olmalı)
        $fixed = 0;
        foreach (['ch_estimates', 'ch_laytime_calcs'] as $t) {
            if (in_array($t, $tables, true)) {
                $fixed += $pdo->exec("UPDATE {$t} SET vessel_id = NULL WHERE vessel_id IS NOT NULL AND vessel_id NOT IN (SELECT id FROM vessels)");
            }
        }
        $violations = [];
        foreach ($tables as $t) {
            foreach ($pdo->query('PRAGMA foreign_key_check(' . ch_transfer_ident($t) . ')')->fetchAll(PDO::FETCH_ASSOC) as $v) {
                $violations[] = "{$v['table']} #{$v['rowid']} → {$v['parent']}";
            }
        }
        if ($violations) {
            throw new RuntimeException('Bağlantısı kopuk kayıtlar: ' . implode('; ', array_slice($violations, 0, 10)) . (count($violations) > 10 ? ' …' : '') . '. Hiçbir şey değiştirilmedi.');
        }

        $result = [
            'at' => now(), 'source' => $pre['meta']['site'], 'exported_at' => $pre['meta']['created_at'], 'backup' => $backupFile,
            'tables' => $report, 'rows' => array_sum(array_column($report, 'imported')),
            'settings' => $settingsNow, 'gecmis' => $pre['summary']['gecmis'], 'notes' => $pre['summary']['notes'],
            'files' => $pre['summary']['files'], 'files_written' => $files['written'], 'files_same' => $files['same'], 'vessel_links_cleared' => $fixed,
        ];
        $pdo->prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')->execute(['ch_transfer_last_import', json_encode($result, CH_TRANSFER_JSON)]);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        $pdo->exec('PRAGMA foreign_keys = ON');
        throw $e;
    }
    $pdo->exec('PRAGMA foreign_keys = ON');

    return $result;
}

function ch_transfer_apply(array $p, array $in): never
{
    $id = (string) ($in['id'] ?? '');
    $file = ch_transfer_incoming_path($id);
    try {
        $result = ch_transfer_import($file);
    } catch (RuntimeException $e) {
        api_error($e->getMessage());
    }
    @unlink($file);
    json_response($result);
}

function ch_transfer_status(): never
{
    $until = (int) setting('ch_transfer_code_until', '0');
    $dec = fn(string $k) => ($v = setting($k)) ? json_decode($v, true) : null;
    json_response([
        'site' => (string) config('site.url'),
        'mode' => chartering_instance() ? 'chartering' : 'full',
        'schema' => (int) db()->query('PRAGMA user_version')->fetchColumn(),
        'counts' => ch_transfer_local_counts(),
        'code_until' => setting('ch_transfer_code') && $until > time() ? date('Y-m-d H:i:s', $until) : null,
        'last_export' => $dec('ch_transfer_last_export'),
        'last_import' => $dec('ch_transfer_last_import'),
        'upload_max' => ini_get('upload_max_filesize'),
    ]);
}
