<?php

declare(strict_types=1);

// Chartering · Vessel Status: the board carries charterers, period, position, next port, agents, cargo name and the
// next dry dock — and none of the commercial fields; a Vessel Status-only account (crew / supply) is held to its board.
// php bin/vessel-status-tests.php

$root = dirname(__DIR__);
$tmp = sys_get_temp_dir() . '/vessel-status-' . bin2hex(random_bytes(4));
mkdir($tmp, 0775, true);
putenv("PANEL_STORAGE={$tmp}");
require $root . '/app/helpers.php';
require $root . '/app/panel/bootstrap.php';
db();
register_shutdown_function(fn() => array_map(fn($x) => @unlink($x), glob("{$tmp}/*") ?: []));

$pass = 0;
$fail = 0;
function eq(mixed $got, mixed $want, string $label): void
{
    global $pass, $fail;
    $ok = $got == $want;
    $ok ? $pass++ : $fail++;
    echo ($ok ? '  ✓ ' : '  ✗ ') . $label . ($ok ? '' : '  — got ' . json_encode($got, JSON_UNESCAPED_UNICODE)) . "\n";
}

$f = ent_insert('ch_fleet', ['vessel' => 'EXAMPLE TRADER', 'ex_name' => 'OLD NAME', 'imo' => '9300001', 'flag' => 'Liberia', 'charterers' => 'Example Charterers',
    'cp_date' => '2026-05-20', 'delivery_date' => '2026-06-01', 'delivery_place' => 'Istanbul', 'period' => '6-8 months', 'redel_min' => '2026-12-01', 'redel_max' => '2027-02-01',
    'redel_place' => 'Med', 'hire_rate' => 14500, 'next_dd' => '2027-05-01', 'notes' => 'SECRET NOTE', 'owners' => 'Example Owners Ltd', 'bank_details' => 'IBAN TR00 SECRET',
    'owners_address' => 'Owners street', 'charterers_address' => 'Charterers street']);
$f2 = ent_insert('ch_fleet', ['vessel' => 'SECOND TRADER', 'status' => 'open']);
ent_insert('ch_port_call', ['fleet_id' => $f['id'], 'port' => 'Aliağa', 'purpose' => 'disch', 'status' => 'sailed', 'eta' => '2026-12-01 06:00', 'ata' => '2026-12-01 07:00', 'atd' => '2026-12-04 18:00',
    'cargo' => 'Steel coils', 'agent_company' => 'Old Agency', 'pda_amount' => 22000, 'pda_status' => 'funded']);
ent_insert('ch_port_call', ['fleet_id' => $f['id'], 'port' => 'Constanta', 'purpose' => 'load', 'eta' => '2026-12-12 08:00', 'cargo' => 'Wheat in bulk',
    'agent_company' => 'Example Agency', 'agent_person' => 'Jane Demo', 'agent_email' => 'ops@example-agency.test', 'agent_mobile' => '+40 700 000 000',
    'pda_amount' => 31000, 'pda_status' => 'requested', 'fda_amount' => 30500, 'notes' => 'SECRET CALL NOTE', 'checklist' => '[{"id":1,"t":"secret item"}]']);
ent_insert('ch_port_call', ['fleet_id' => $f['id'], 'port' => 'Closed Port', 'status' => 'closed']);
insert('ch_noon_reports', ['fleet_id' => $f['id'], 'kind' => 'noon', 'at_utc' => '2026-12-09 09:00', 'lat' => 41.035, 'lon' => 28.97, 'speed' => 11.5, 'next_port' => 'CONSTANTA',
    'eta' => '2026-12-12 08:00', 'fo_rob' => 321.5, 'raw' => 'SECRET RAW REPORT']);
insert('ch_watchlist', ['name' => 'EXAMPLE TRADER', 'imo' => '9300001', 'last_lat' => 42.5, 'last_lon' => 29.5, 'last_sog' => 12.1, 'last_time' => '2026-12-10 06:00:00', 'last_source' => 'pelyr',
    'ais_dest' => 'CONSTANTA', 'grp' => 'fixed']);
$wid = (int) scalar('SELECT id FROM ch_watchlist');
insert('ch_watch_events', ['watch_id' => $wid, 'code' => 'ATS', 'port' => 'ALIAGA', 'at' => '2026-12-04 18:00', 'tz' => 'LT']);

$board = ch_status_board();
$v = array_values(array_filter($board, fn($x) => $x['vessel'] === 'EXAMPLE TRADER'))[0];
$json = json_encode($board, JSON_UNESCAPED_UNICODE);

echo "What the board shows\n";
eq(count($board), 2, 'every Fleet vessel is on the board');
eq([$v['charterers'], $v['period'], $v['delivery_date'], $v['redel_min'], $v['redel_max'], $v['redel_place']], ['Example Charterers', '6-8 months', '2026-06-01', '2026-12-01', '2027-02-01', 'Med'], 'charterers, period, delivery and redelivery');
eq([$v['ex_name'], $v['imo'], $v['flag'], $v['next_dd']], ['OLD NAME', '9300001', 'Liberia', '2027-05-01'], 'vessel particulars and next dry dock');
eq(array_column($v['calls'], 'port'), ['ALIAĞA', 'CONSTANTA'], 'active calls in order (closed ones left out)');
eq([$v['calls'][1]['agent_company'], $v['calls'][1]['agent_person'], $v['calls'][1]['agent_email'], $v['calls'][1]['agent_mobile']], ['Example Agency', 'Jane Demo', 'ops@example-agency.test', '+40 700 000 000'], 'agent contact details');
eq($v['cargo'], 'Wheat in bulk', 'cargo name from the next call (not the sailed one)');
eq([$v['position']['source'], $v['position']['lat'], $v['position']['at']], ['ais', 42.5, '2026-12-10 06:00'], 'newest position wins (AIS newer than the noon report)');
eq($v['report_next']['port'], 'CONSTANTA', 'next port from the master’s report');
eq($v['events'][0]['code'] . ' ' . $v['events'][0]['port'], 'ATS ALIAGA', 'latest vessel events from Position Monitor');

echo "What it never shows\n";
foreach (['hire_rate', 'cp_date', 'notes', 'owners', 'bank_details', 'owners_address', 'charterers_address', 'hs_schedule', 'perf_kn', 'open_port'] as $k) {
    eq(array_key_exists($k, $v), false, "no {$k} on the vessel");
}
foreach (['pda_amount', 'pda_status', 'fda_amount', 'fda_status', 'notes', 'checklist', 'last_contact_note', 'voy_ref'] as $k) {
    eq(array_key_exists($k, $v['calls'][1]), false, "no {$k} on the port call");
}
foreach (['14500', 'SECRET', 'IBAN', '22000', '31000', '30500', '321.5', 'Example Owners'] as $needle) {
    eq(str_contains($json, $needle), false, "“{$needle}” appears nowhere in the response");
}

echo "Crew / supply account\n";
$viewer = ['role' => 'uye', 'pages' => ['ch-status'], 'origin' => 'chartering'];
$broker = ['role' => 'uye', 'pages' => ['ch-status', 'ch-fleet'], 'origin' => 'chartering'];
eq(ch_view_only($viewer), true, 'only Vessel Status → view-only');
eq(ch_view_only($broker), false, 'with other pages → normal desk account');
eq(ch_view_only(['role' => 'yonetici', 'pages' => ['ch-status']]), false, 'the administrator is never view-only');
eq(ch_view_only(['role' => 'uye', 'pages' => null]), false, 'all pages → not view-only');
eq(chartering_only($viewer), true, 'view-only account never opens the operations panel');
foreach (['/api/chartering/status' => true, '/api/oturum/ben' => true, '/api/live' => true, '/api/notlar' => true,
    '/api/chartering/fleet' => false, '/api/chartering/deadlines' => false, '/api/chartering/upcoming' => false, '/api/chartering/tc' => false,
    '/api/chartering/vessel-profiles' => false, '/api/chartering/ports' => false, '/api/gecmis' => false, '/api/chartering/port-calls' => false] as $path => $want) {
    eq(chartering_api_allowed($viewer, $path), $want, ($want ? 'allowed ' : 'blocked ') . $path);
}
eq(chartering_api_allowed($broker, '/api/chartering/deadlines'), true, 'a normal desk account keeps its routes');

echo "\n{$pass} passed, {$fail} failed\n";
exit($fail ? 1 : 0);
