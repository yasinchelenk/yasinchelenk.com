<?php

declare(strict_types=1);

/**
 * CHARTERING · Fleet · Noon reports: the masters' noon / COSP / EOSP / port reports of the vessels in Fleet, kept per
 * vessel — position, speed, distance, steaming hours, daily consumption and ROB per fuel group (FO = VLSFO / HSFO /
 * ULSFO, GO = LSMGO / MGO / MDO), Beaufort / Douglas, next port and ETA, drafts.
 * The reports are read in the browser (chartering/engine/noon.js) from the pasted e-mail text; the server stores the
 * fields (and the text, for checking) and keeps one report per vessel + type + time.
 * The vessel's CP speed & consumption warranty (perf_kn / perf_fo / perf_go) is kept on ch_fleet so the vessel page can
 * compare the reports with it and hand them to the TC Desk's speed & consumption claim.
 */

const CH_NOON_FIELDS = [
    'fleet_id' => 'int', 'kind' => 'enum:noon|cosp|eosp|dep|arr|port|other', 'at_utc' => 'datetime', 'at_lt' => 'datetime', 'utc_offset' => 'num',
    'lat' => 'num', 'lon' => 'num', 'course' => 'num', 'speed' => 'num', 'distance' => 'num', 'hours' => 'num', 'dist_to_go' => 'num',
    'fo_cons' => 'num3', 'go_cons' => 'num3', 'fo_rob' => 'num3', 'go_rob' => 'num3', 'fw_rob' => 'num3', 'bf' => 'int', 'dss' => 'int', 'wind' => 'text',
    'next_port' => 'upper', 'eta' => 'datetime', 'eta_zone' => 'text', 'draft_fwd' => 'num', 'draft_aft' => 'num',
    'condition' => 'enum:ballast|laden|part', 'voy_ref' => 'text', 'remarks' => 'text', 'source' => 'text', 'message_id' => 'text', 'raw' => 'text',
];

/** CP speed & consumption warranty on the vessel (good weather, about): knots, FO t/day, GO t/day, the clause as text */
const CH_FLEET_PERF = ['perf_kn' => 'num', 'perf_fo' => 'num', 'perf_go' => 'num', 'perf_note' => 'text'];

function chartering_migrate_137(PDO $pdo): void
{
    $type = fn(string $t) => in_array($t, ['num', 'num3'], true) ? 'REAL' : ($t === 'int' ? 'INTEGER' : 'TEXT');
    $cols = implode(",\n", array_map(fn($k) => "{$k} " . $type(CH_NOON_FIELDS[$k]), array_diff(array_keys(CH_NOON_FIELDS), ['fleet_id'])));
    $pdo->exec("CREATE TABLE IF NOT EXISTS ch_noon_reports (id INTEGER PRIMARY KEY, fleet_id INTEGER NOT NULL REFERENCES ch_fleet(id) ON DELETE CASCADE,\n{$cols},\n"
        . 'created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_ch_noon_fleet ON ch_noon_reports(fleet_id, at_utc)');
    $have = array_column($pdo->query('PRAGMA table_info(ch_fleet)')->fetchAll(), 'name');
    foreach (CH_FLEET_PERF as $k => $t) {
        if (!in_array($k, $have, true)) {
            $pdo->exec("ALTER TABLE ch_fleet ADD COLUMN {$k} " . ($t === 'num' ? 'REAL' : 'TEXT'));
        }
    }
}

/** Sort / duplicate key of a report: its UTC time, else its local time */
const CH_NOON_AT = 'COALESCE(at_utc, at_lt)';

entity_define('ch_noon_report', [
    'table'  => 'ch_noon_reports',
    'page'   => 'ch-fleet',
    'undo'   => true,
    'label'  => fn($r) => trim(((string) scalar('SELECT vessel FROM ch_fleet WHERE id = ?', [$r['fleet_id']])) . ' · ' . strtoupper((string) ($r['kind'] ?? 'noon'))
        . ' ' . (string) ($r['at_utc'] ?? $r['at_lt'] ?? '')),
    'fields' => CH_NOON_FIELDS,
    'prepare' => function (array $d, ?array $before): array {
        $m = array_merge($before ?? [], $d);
        if (empty($m['fleet_id']) || !scalar('SELECT 1 FROM ch_fleet WHERE id = ?', [$m['fleet_id']])) {
            api_error('Gemi bulunamadı (Fleet).');
        }
        if ($before && array_key_exists('fleet_id', $d) && (int) $d['fleet_id'] !== (int) $before['fleet_id']) {
            api_error('Rapor başka bir gemiye taşınamaz.');
        }
        if (empty($m['at_utc']) && empty($m['at_lt'])) {
            api_error('Raporun tarih-saatini girin (UTC ya da LT).');
        }
        foreach (['lat' => 90, 'lon' => 180] as $k => $max) {
            if (isset($m[$k]) && $m[$k] !== null && abs((float) $m[$k]) > $max) {
                api_error($k === 'lat' ? 'Enlem ±90 arasında olmalı.' : 'Boylam ±180 arasında olmalı.');
            }
        }
        foreach (['bf' => 12, 'dss' => 9] as $k => $max) {
            if (isset($m[$k]) && $m[$k] !== null && ((int) $m[$k] < 0 || (int) $m[$k] > $max)) {
                api_error(strtoupper($k) . " 0–{$max} arasında olmalı.");
            }
        }
        if (isset($m['hours']) && $m['hours'] !== null && ((float) $m['hours'] < 0 || (float) $m['hours'] > 72)) {
            api_error('Seyir saati 0–72 arasında olmalı.');
        }
        // UTC from the local time and the offset, when only LT was given
        if (empty($m['at_utc']) && !empty($m['at_lt']) && isset($m['utc_offset']) && $m['utc_offset'] !== null) {
            $d['at_utc'] = gmdate('Y-m-d H:i', (int) (strtotime("{$m['at_lt']} UTC") - (float) $m['utc_offset'] * 3600));
            $m['at_utc'] = $d['at_utc'];
        }
        // One report per vessel, type and time; the same e-mail only once
        $kind = $m['kind'] ?? 'noon';
        $at = $m['at_utc'] ?? null;
        $dup = $at ? scalar('SELECT id FROM ch_noon_reports WHERE fleet_id = ? AND kind = ? AND at_utc = ? AND id <> ?', [$m['fleet_id'], $kind, $at, $before['id'] ?? 0])
            : scalar('SELECT id FROM ch_noon_reports WHERE fleet_id = ? AND kind = ? AND at_utc IS NULL AND at_lt = ? AND id <> ?', [$m['fleet_id'], $kind, $m['at_lt'], $before['id'] ?? 0]);
        if (!$dup && !empty($m['message_id'])) {
            $dup = scalar('SELECT id FROM ch_noon_reports WHERE message_id = ? AND fleet_id = ? AND id <> ?', [$m['message_id'], $m['fleet_id'], $before['id'] ?? 0]);
        }
        if ($dup) {
            api_error('Bu rapor bu gemi için zaten kayıtlı (aynı tür ve saat).', 409, ['id' => (int) $dup]);
        }
        if (isset($d['raw']) && $d['raw'] !== null) {
            $d['raw'] = mb_substr((string) $d['raw'], 0, 20000);
        }
        return $d + ($before ? [] : ['kind' => 'noon']);
    },
]);

/** ?fleet_id= one vessel (newest first, ?limit) · ?from=&to= (UTC dates) */
function ch_noon_list(array $p, array $in): never
{
    $where = [];
    $args = [];
    if (!empty($in['fleet_id'])) {
        $where[] = 'r.fleet_id = ?';
        $args[] = (int) $in['fleet_id'];
    }
    if (!empty($in['from'])) {
        $where[] = 'COALESCE(r.at_utc, r.at_lt) >= ?';
        $args[] = (string) $in['from'];
    }
    if (!empty($in['to'])) {
        $where[] = 'COALESCE(r.at_utc, r.at_lt) <= ?';
        $args[] = $in['to'] . (strlen((string) $in['to']) === 10 ? ' 23:59' : '');
    }
    $limit = max(1, min(2000, (int) ($in['limit'] ?? 500)));
    $raw = !empty($in['raw']) ? 'r.raw' : 'NULL AS raw';
    json_response(rows("SELECT r.id, r.fleet_id, r.kind, r.at_utc, r.at_lt, r.utc_offset, r.lat, r.lon, r.course, r.speed, r.distance, r.hours, r.dist_to_go,
        r.fo_cons, r.go_cons, r.fo_rob, r.go_rob, r.fw_rob, r.bf, r.dss, r.wind, r.next_port, r.eta, r.eta_zone, r.draft_fwd, r.draft_aft, r.condition,
        r.voy_ref, r.remarks, r.source, r.message_id, {$raw}, r.created_at, r.created_by, f.vessel
        FROM ch_noon_reports r JOIN ch_fleet f ON f.id = r.fleet_id" . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
        . ' ORDER BY COALESCE(r.at_utc, r.at_lt) DESC, r.id DESC LIMIT ' . $limit, $args));
}

/** Each vessel's latest report, latest position and latest ROB (for the Fleet overview and the morning brief). */
function ch_noon_latest(): never
{
    $out = [];
    foreach (rows('SELECT id FROM ch_fleet') as $f) {
        $id = (int) $f['id'];
        $last = row('SELECT * FROM ch_noon_reports WHERE fleet_id = ? ORDER BY ' . CH_NOON_AT . ' DESC, id DESC LIMIT 1', [$id]);
        if (!$last) {
            continue;
        }
        unset($last['raw']);
        $pos = row('SELECT id, kind, at_utc, at_lt, lat, lon, speed, next_port, eta, eta_zone FROM ch_noon_reports WHERE fleet_id = ? AND lat IS NOT NULL AND lon IS NOT NULL ORDER BY ' . CH_NOON_AT . ' DESC, id DESC LIMIT 1', [$id]);
        $rob = row('SELECT id, kind, at_utc, at_lt, fo_rob, go_rob, fw_rob FROM ch_noon_reports WHERE fleet_id = ? AND (fo_rob IS NOT NULL OR go_rob IS NOT NULL) ORDER BY ' . CH_NOON_AT . ' DESC, id DESC LIMIT 1', [$id]);
        $out[] = ['fleet_id' => $id, 'last' => $last, 'pos' => $pos, 'rob' => $rob,
            'count' => (int) scalar('SELECT COUNT(*) FROM ch_noon_reports WHERE fleet_id = ?', [$id])];
    }
    json_response($out);
}

function ch_noon_get(array $p): never
{
    json_response(row('SELECT * FROM ch_noon_reports WHERE id = ?', [$p['id']]) ?? api_error('Rapor bulunamadı.', 404));
}

/** Excel of a vessel's reports (all columns), for the charterers / owners' technical department */
function ch_noon_export(array $p, array $in): never
{
    require_once dirname(__DIR__) . '/lib/xlsx.php';
    $f = row('SELECT * FROM ch_fleet WHERE id = ?', [(int) ($in['fleet_id'] ?? 0)]) ?? api_error('Gemi bulunamadı.', 404);
    $list = rows('SELECT * FROM ch_noon_reports WHERE fleet_id = ? ORDER BY ' . CH_NOON_AT . ', id', [$f['id']]);
    $head = ['Type', 'UTC', 'LT', 'Lat', 'Lon', 'Course', 'Speed kn', 'Dist nm', 'Hours', 'To go nm', 'FO cons t', 'GO cons t', 'FO ROB t', 'GO ROB t', 'FW ROB t',
        'BF', 'DSS', 'Next port', 'ETA', 'ETA zone', 'Draft F', 'Draft A', 'Condition', 'Voyage', 'Remarks'];
    $rows = [[['v' => "{$f['vessel']} · noon reports", 's' => 'title']], [], array_map(fn($x) => ['v' => $x, 's' => 'head'], $head)];
    $numv = fn($x, string $s = '') => $x === null ? '' : ['v' => (float) $x, 's' => $s];
    foreach ($list as $r) {
        $rows[] = [strtoupper((string) $r['kind']), (string) ($r['at_utc'] ?? ''), (string) ($r['at_lt'] ?? ''), $numv($r['lat']), $numv($r['lon']), $numv($r['course']),
            $numv($r['speed']), $numv($r['distance']), $numv($r['hours']), $numv($r['dist_to_go']), $numv($r['fo_cons'], 'qty'), $numv($r['go_cons'], 'qty'),
            $numv($r['fo_rob'], 'qty'), $numv($r['go_rob'], 'qty'), $numv($r['fw_rob'], 'qty'), $numv($r['bf']), $numv($r['dss']), (string) ($r['next_port'] ?? ''),
            (string) ($r['eta'] ?? ''), (string) ($r['eta_zone'] ?? ''), $numv($r['draft_fwd']), $numv($r['draft_aft']), (string) ($r['condition'] ?? ''),
            (string) ($r['voy_ref'] ?? ''), (string) ($r['remarks'] ?? '')];
    }
    $tmp = tempnam(sys_get_temp_dir(), 'chnoon');
    xlsx_write_book($tmp, [['name' => 'NOON REPORTS', 'rows' => $rows, 'cols' => [8, 17, 17, 9, 9, 7, 8, 8, 7, 9, 9, 9, 9, 9, 9, 5, 5, 16, 17, 10, 7, 7, 9, 9, 40]]]);
    $bytes = (string) file_get_contents($tmp);
    @unlink($tmp);
    $name = "{$f['vessel']} noon reports.xlsx";
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Length: ' . strlen($bytes));
    header(sprintf('Content-Disposition: attachment; filename="%s"; filename*=UTF-8\'\'%s', preg_replace('/[^\x20-\x7E]/', '_', $name), rawurlencode($name)));
    echo $bytes;
    exit;
}

function module_routes_chartering_noon(): void
{
    route('GET', '/api/chartering/noon-reports', 'ch_noon_list', 'ch-fleet');
    route('GET', '/api/chartering/noon-reports/latest', 'ch_noon_latest', 'ch-fleet');
    route('GET', '/api/chartering/noon-reports/export', 'ch_noon_export', 'ch-fleet');
    route('GET', '/api/chartering/noon-reports/{id}', 'ch_noon_get', 'ch-fleet');
    crud_routes('ch_noon_report', '/api/chartering/noon-reports');
}
