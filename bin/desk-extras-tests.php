<?php

declare(strict_types=1);

// Chartering Desk additions (Dec 2026): noon reports, debit notes, port call checklist, open positions, follow-ups,
// claims — on a temporary database.
// php bin/desk-extras-tests.php

$root = dirname(__DIR__);
// Child mode: one insert that should be refused (api_error ends the process, so each check runs on its own)
if (($argv[1] ?? '') === '--try') {
    putenv('PANEL_STORAGE=' . $argv[4]);
    require $root . '/app/helpers.php';
    require $root . '/app/panel/bootstrap.php';
    ent_insert($argv[2], json_decode($argv[3], true));
    echo 'saved';
    exit;
}
$tmp = sys_get_temp_dir() . '/desk-extras-' . bin2hex(random_bytes(4));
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
function refused(string $entity, array $data, string $label): void
{
    global $tmp;
    $out = (string) shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__FILE__) . ' --try ' . escapeshellarg($entity) . ' ' . escapeshellarg(json_encode($data)) . ' ' . escapeshellarg($tmp) . ' 2>/dev/null');
    eq(str_contains($out, '"error"') ? 'refused' : $out, 'refused', $label);
}

$f = ent_insert('ch_fleet', ['vessel' => 'EXAMPLE TRADER', 'imo' => '9300001', 'charterers' => 'Example Charterers Ltd', 'owners' => 'Example Owners Ltd',
    'delivery_date' => '2026-08-14', 'delivery_time' => '0145', 'delivery_place' => 'Aliaga', 'redel_place' => 'DLOSP 1 SP Med', 'flag' => 'Malta']);

echo "Noon reports\n";
$r = ent_insert('ch_noon_report', ['fleet_id' => $f['id'], 'kind' => 'noon', 'at_lt' => '2026-12-08 12:00', 'utc_offset' => -3, 'speed' => 12.1, 'fo_rob' => 422.68]);
eq($r['at_utc'], '2026-12-08 15:00', 'UTC worked out from LT and the offset');
refused('ch_noon_report', ['fleet_id' => $f['id'], 'kind' => 'noon', 'at_utc' => '2026-12-08 15:00'], 'the same report twice is refused');
refused('ch_noon_report', ['fleet_id' => $f['id'], 'kind' => 'noon'], 'a report without a time is refused');
refused('ch_noon_report', ['fleet_id' => $f['id'], 'kind' => 'noon', 'at_utc' => '2026-12-09 15:00', 'bf' => 14], 'Beaufort over 12 is refused');
$cosp = ent_insert('ch_noon_report', ['fleet_id' => $f['id'], 'kind' => 'cosp', 'at_utc' => '2026-12-08 15:00', 'fo_rob' => 500]);
eq($cosp['kind'], 'cosp', 'a COSP at the same time as a noon report is a different report');

echo "Debit notes\n";
setting_set('ch_dn_last', '2026-022');
$dn = ent_insert('ch_debit_note', ['fleet_id' => $f['id'], 'dn_date' => '2026-12-09', 'kind' => 'lashing', 'items' => [
    ['type' => 'heading', 'desc' => 'Crew lashing & reefer bonus'], ['type' => 'line', 'desc' => 'Voy 9-10', 'amount' => 1240],
    ['type' => 'line', 'desc' => 'Voy 11-16', 'days' => 2088, 'daily' => 2], ['type' => 'note', 'desc' => 'As per CP clause 54'], ['type' => 'line', 'desc' => '']]]);
eq($dn['dn_no'], '2026-023', 'numbering continues after the last number used outside the system');
eq([(float) $dn['total'], count($dn['items'])], [5416.0, 4], 'total = fixed amount + qty × rate; empty line dropped');
eq([$dn['bill_to'], $dn['owners'], $dn['flag'], $dn['delivery'], $dn['redelivery']], ['Example Charterers Ltd', 'Example Owners Ltd', 'Malta', '14.08.2026 01:45 GMT Aliaga', 'DLOSP 1 SP Med'],
    'bill-to, letterhead, flag and delivery / redelivery taken from the vessel');
$dn2 = ent_insert('ch_debit_note', ['fleet_id' => $f['id'], 'dn_date' => '2026-12-10']);
eq($dn2['dn_no'], '2026-024', 'next number');
refused('ch_debit_note', ['fleet_id' => $f['id'], 'dn_no' => '2026-023'], 'a number already used is refused');
$dn = ent_update('ch_debit_note', $dn['id'], ['status' => 'sent']);
eq($dn['sent_date'], date('Y-m-d'), 'sent date set when marked sent');
$pdf = ch_dn_pdf(ch_dn_payload((int) $dn['id']));
eq(str_starts_with($pdf, '%PDF'), true, 'PDF drawn');
eq(ch_dn_bank_rows("ACCOUNT NAME: Example Owners\nIBAN NO   TR00 0000\nSWIFT\tEXAMTRIS"), [['ACCOUNT NAME', 'Example Owners'], ['IBAN NO', 'TR00 0000'], ['SWIFT', 'EXAMTRIS']], 'bank lines: colon, spaces or tab');

echo "Port call checklist\n";
$c = ent_insert('ch_port_call', ['fleet_id' => $f['id'], 'port' => 'Santos', 'eta' => '2026-12-11 10:00', 'checklist' => [
    ['id' => 'a', 't' => 'ANVISA free pratique', 'before_h' => 48], ['id' => 'b', 't' => 'Crew list to agent', 'done' => true], ['id' => 'c', 't' => '  ']]]);
$list = json_decode((string) $c['checklist'], true);
eq(count($list), 2, 'empty item dropped');
eq([$list[1]['done'], !empty($list[1]['done_at'])], [true, true], 'ticked item keeps when it was done');
$due = array_values(array_filter(ch_port_call_checklist_due(), fn($x) => $x['call_id'] === (int) $c['id']));
eq([count($due), $due[0]['date'] ?? null], [1, '2026-12-09'], 'open item due ETA − 48 h; done item not listed');

echo "Open positions\n";
$f = ent_update('ch_fleet', $f['id'], ['open_port' => 'Santos', 'open_from' => '2026-12-20', 'open_to' => '2026-12-25', 'open_hide' => 0]);
eq([$f['open_port'], $f['open_from'], $f['open_hide']], ['SANTOS', '2026-12-20', 0], 'open position stored on the vessel');

echo "Follow-ups\n";
$fu = ent_insert('ch_followup', ['subject' => 'MV Example / fresh update', 'message_id' => '<m1@example.test>', 'fleet_id' => $f['id'], 'due' => '2026-12-09']);
eq([$fu['status'], $fu['source']], ['open', 'manual'], 'open by default');
refused('ch_followup', ['subject' => 'again', 'message_id' => '<m1@example.test>'], 'the same mail twice is refused');
refused('ch_followup', ['subject' => 'x', 'mail_link' => 'javascript:alert(1)'], 'only https links');
$fu = ent_update('ch_followup', $fu['id'], ['status' => 'done']);
eq(!empty($fu['done_at']), true, 'done time set');

echo "Claims\n";
$cl = ent_insert('ch_claim', ['title' => 'Cargo shortage', 'fleet_id' => $f['id'], 'time_bar' => '2027-12-01']);
eq([$cl['ref'], $cl['vessel'], $cl['status']], ['CL-' . date('Y') . '-001', 'EXAMPLE TRADER', 'open'], 'reference, vessel name from Fleet, open');
$cl2 = ent_insert('ch_claim', ['title' => 'Off-hire dispute']);
eq($cl2['ref'], 'CL-' . date('Y') . '-002', 'next reference');
ent_insert('ch_claim_event', ['claim_id' => $cl['id'], 'kind' => 'mail_out', 'text' => 'Notice to P&I']);
eq((int) ent_row('ch_claim', $cl['id'])['events'], 1, 'timeline counted on the file');
refused('ch_claim_event', ['claim_id' => $cl['id'], 'text' => ' '], 'empty timeline entry refused');
ent_delete('ch_claim', $cl['id']);
eq((int) scalar('SELECT COUNT(*) FROM ch_claim_events WHERE claim_id = ?', [$cl['id']]), 0, 'deleting the file deletes its timeline');

echo "Deleting the vessel\n";
ent_delete('ch_fleet', $f['id']);
eq([(int) scalar('SELECT COUNT(*) FROM ch_noon_reports'), (int) scalar('SELECT COUNT(*) FROM ch_debit_notes'), scalar('SELECT fleet_id FROM ch_followups')], [0, 0, null],
    'noon reports and debit notes go with the vessel; follow-ups lose the link');

echo "\n{$pass} passed, {$fail} failed\n";
exit($fail ? 1 : 0);
