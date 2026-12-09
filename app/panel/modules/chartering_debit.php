<?php

declare(strict_types=1);

/**
 * CHARTERING · Fleet · Debit notes: the owners' debit notes to charterers outside the hire statement — EU ETS
 * allowances, crew lashing / reefer bonus, C/V/E, bunkers, war risk premium, claims … — in the company's layout:
 * owners' letterhead (name + address lines), "Bill To" + DEBIT NOTE date / number, the vessel block (vessel, IMO, flag,
 * due date, CP date, delivery and redelivery time and place), Description / Day/s / Daily / Amount, SUB TOTAL and the
 * bank account details.
 * Numbering "YYYY-NNN" runs over all vessels within a year; the last number used outside the system can be set
 * (setting ch_dn_last) so the next one follows it. A sent note can be posted to Accounts as a receivable; when it is
 * marked paid the payment is added there too.
 * Commercial data (charterers, amounts, bank details) lives only in the database — never in the repository.
 */

const CH_DN_FIELDS = [
    'fleet_id' => 'int', 'dn_no' => 'text', 'dn_date' => 'date', 'due_date' => 'date',
    'kind' => 'enum:eua|lashing|reefer|cve|bunkers|war_risk|hire|claim|other', 'subject' => 'text',
    'owners' => 'text', 'owners_address' => 'text', 'bill_to' => 'text', 'bill_to_address' => 'text',
    'cp_date' => 'date', 'flag' => 'text', 'delivery' => 'text', 'redelivery' => 'text',
    'currency' => 'enum:USD|EUR|GBP|TRY', 'items' => 'json', 'total' => 'num', 'bank' => 'text', 'remarks' => 'text',
    'status' => 'enum:draft|sent|paid|cancelled', 'sent_date' => 'date', 'paid_date' => 'date', 'paid_amount' => 'num', 'ledger_id' => 'int', 'notes' => 'text',
];

function chartering_migrate_138(PDO $pdo): void
{
    $type = fn(string $t) => $t === 'num' ? 'REAL' : ($t === 'int' ? 'INTEGER' : 'TEXT');
    $cols = implode(",\n", array_map(fn($k) => "{$k} " . $type(CH_DN_FIELDS[$k]), array_diff(array_keys(CH_DN_FIELDS), ['fleet_id'])));
    $pdo->exec("CREATE TABLE IF NOT EXISTS ch_debit_notes (id INTEGER PRIMARY KEY, fleet_id INTEGER NOT NULL REFERENCES ch_fleet(id) ON DELETE CASCADE,\n{$cols},\n"
        . 'created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_ch_dn_fleet ON ch_debit_notes(fleet_id)');
    $have = array_column($pdo->query('PRAGMA table_info(ch_fleet)')->fetchAll(), 'name');
    if (!in_array('flag', $have, true)) {
        $pdo->exec('ALTER TABLE ch_fleet ADD COLUMN flag TEXT');
    }
}

const CH_DN_KINDS = ['eua' => 'EU ETS allowances', 'lashing' => 'Crew lashing bonus', 'reefer' => 'Reefer bonus', 'cve' => 'C/V/E',
    'bunkers' => 'Bunkers', 'war_risk' => 'War risk premium', 'hire' => 'Hire', 'claim' => 'Claim', 'other' => 'Other'];

/** "2026-022" → [2026, 22]; anything else → null */
function ch_dn_parse_no(?string $no): ?array
{
    return $no !== null && preg_match('/^(\d{4})\s*[-\/]\s*(\d{1,4})$/', trim($no), $m) ? [(int) $m[1], (int) $m[2]] : null;
}

/** Next number in the year of $date: one after the highest in the system or the last one used outside it (ch_dn_last). */
function ch_dn_next_no(string $date): string
{
    $year = (int) substr($date, 0, 4);
    $max = 0;
    foreach (rows('SELECT dn_no FROM ch_debit_notes WHERE dn_no LIKE ?', ["{$year}-%"]) as $r) {
        $p = ch_dn_parse_no($r['dn_no']);
        if ($p && $p[0] === $year) {
            $max = max($max, $p[1]);
        }
    }
    $last = ch_dn_parse_no(setting('ch_dn_last'));
    if ($last && $last[0] === $year) {
        $max = max($max, $last[1]);
    }

    return sprintf('%d-%03d', $year, $max + 1);
}

/** Items as sent by the browser → clean list: [{type: heading|line|note, desc, days, daily, amount}] and their total */
function ch_dn_items(mixed $v): array
{
    $list = is_string($v) ? (json_decode($v, true) ?? api_error('Kalemler okunamadı.')) : (is_array($v) ? $v : []);
    $out = [];
    $total = 0.0;
    $num = fn($x) => is_numeric($x) ? (float) $x : null;
    foreach (array_slice(array_values(array_filter($list, 'is_array')), 0, 200) as $it) {
        $type = in_array($it['type'] ?? '', ['heading', 'line', 'note'], true) ? $it['type'] : 'line';
        $desc = mb_substr(trim((string) ($it['desc'] ?? '')), 0, 400);
        $days = $num($it['days'] ?? null);
        $daily = $num($it['daily'] ?? null);
        // amount: a fixed amount as typed (kept); value: what the line is worth (fixed amount, else qty × rate)
        $amount = $num($it['amount'] ?? null);
        $value = $amount ?? ($days !== null && $daily !== null ? round($days * $daily, 2) : null);
        if ($desc === '' && $value === null) {
            continue;
        }
        $row = ['type' => $type, 'desc' => $desc];
        if ($type === 'line') {
            $row += ['days' => $days, 'unit' => mb_substr(trim((string) ($it['unit'] ?? '')), 0, 20), 'daily' => $daily, 'amount' => $amount, 'value' => $value];
            $total += (float) $value;
        }
        $out[] = $row;
    }

    return [$out, round($total, 2)];
}

/** "15.06.2026 01:45 GMT ALIAGA" style text of the vessel's delivery / redelivery for the vessel block */
function ch_dn_fleet_text(array $f, string $which): ?string
{
    $d = static fn(?string $iso) => $iso && preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $iso, $m) ? "{$m[3]}.{$m[2]}.{$m[1]}" : null;
    $bits = $which === 'delivery'
        ? [$d($f['delivery_date'] ?? null), !empty($f['delivery_time']) ? "{$f['delivery_time']} GMT" : null, $f['delivery_place'] ?? null]
        : [$f['redel_place'] ?? null];
    $t = trim(implode(' ', array_filter($bits, fn($x) => $x !== null && $x !== '')));

    return $t === '' ? null : $t;
}

entity_define('ch_debit_note', [
    'table'  => 'ch_debit_notes',
    'page'   => 'ch-fleet',
    'undo'   => true,
    'label'  => fn($r) => trim(((string) scalar('SELECT vessel FROM ch_fleet WHERE id = ?', [$r['fleet_id']])) . ' · Debit note ' . ($r['dn_no'] ?? '')),
    'fields' => CH_DN_FIELDS,
    'load'   => fn(int $id) => ch_dn_decode(row('SELECT * FROM ch_debit_notes WHERE id = ?', [$id])),
    'prepare' => function (array $d, ?array $before): array {
        $m = array_merge($before ?? [], $d);
        $f = empty($m['fleet_id']) ? null : row('SELECT * FROM ch_fleet WHERE id = ?', [$m['fleet_id']]);
        $f || api_error('Gemi bulunamadı (Fleet).');
        if ($before && array_key_exists('fleet_id', $d) && (int) $d['fleet_id'] !== (int) $before['fleet_id']) {
            api_error('Debit note başka bir gemiye taşınamaz.');
        }
        if (array_key_exists('items', $d)) {
            [$items, $total] = ch_dn_items($d['items']);
            $d['items'] = json_encode($items, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
            $d['total'] = $total;
        }
        if (!$before) {
            $d['dn_date'] ??= date('Y-m-d');
            $d['status'] ??= 'draft';
            $d['currency'] ??= 'USD';
            $d['kind'] ??= 'other';
            // Letterhead, bill-to, vessel block and bank from the vessel unless given
            $d['owners'] ??= $f['owners'];
            $d['owners_address'] ??= $f['owners_address'];
            $d['bill_to'] ??= $f['charterers'];
            $d['bill_to_address'] ??= $f['charterers_address'];
            $d['cp_date'] ??= $f['cp_date'];
            $d['flag'] ??= $f['flag'];
            $d['bank'] ??= $f['bank_details'];
            $d['delivery'] ??= ch_dn_fleet_text($f, 'delivery');
            $d['redelivery'] ??= ch_dn_fleet_text($f, 'redelivery');
            $d['items'] ??= '[]';
            $d['total'] ??= 0;
        }
        $m = array_merge($before ?? [], $d);
        if (empty($m['dn_no'])) {
            $d['dn_no'] = ch_dn_next_no((string) $m['dn_date']);
        } elseif (array_key_exists('dn_no', $d)) {
            $d['dn_no'] = trim((string) $d['dn_no']);
            if (scalar('SELECT 1 FROM ch_debit_notes WHERE dn_no = ? AND id <> ?', [$d['dn_no'], $before['id'] ?? 0])) {
                api_error("Debit note {$d['dn_no']} zaten var.");
            }
        }
        if (!empty($m['due_date']) && !empty($m['dn_date']) && $m['due_date'] < $m['dn_date']) {
            api_error('Vade tarihi debit note tarihinden önce olamaz.');
        }
        if (trim((string) ($m['bill_to'] ?? '')) === '') {
            api_error('Bill To (kiracı) gerekli.');
        }
        if (($d['status'] ?? null) === 'sent' && empty($m['sent_date'])) {
            $d['sent_date'] = date('Y-m-d');
        }
        if (($d['status'] ?? null) === 'paid') {
            $d['paid_date'] = $m['paid_date'] ?: date('Y-m-d');
            $d['sent_date'] = $m['sent_date'] ?: ($m['dn_date'] ?? date('Y-m-d'));
            if (!isset($m['paid_amount']) || $m['paid_amount'] === null) {
                $d['paid_amount'] = $m['total'] ?? null;
            }
        }
        return $d;
    },
    // Paid: the payment goes onto the linked Accounts entry (once)
    'after' => function (string $action, array $row, ?array $before, array $changed): void {
        if ($action !== 'update' || empty($row['ledger_id']) || !array_intersect(['status', 'paid_amount', 'paid_date'], $changed) || $row['status'] !== 'paid') {
            return;
        }
        $l = row('SELECT * FROM ch_ledger WHERE id = ?', [$row['ledger_id']]);
        if (!$l) {
            return;
        }
        $pays = json_decode((string) ($l['payments'] ?? '[]'), true) ?: [];
        $tag = "DN {$row['dn_no']}";
        if (array_filter($pays, fn($p) => str_contains((string) ($p['note'] ?? ''), $tag))) {
            return;
        }
        $pays[] = ['date' => $row['paid_date'] ?? date('Y-m-d'), 'amount' => (float) ($row['paid_amount'] ?? $row['total']), 'note' => "{$tag} paid"];
        ent_update('ch_ledger', (int) $l['id'], ['payments' => json_encode($pays, JSON_UNESCAPED_UNICODE)]);
    },
]);

function ch_dn_decode(?array $r): ?array
{
    if ($r) {
        $r['items'] = json_decode((string) ($r['items'] ?? '[]'), true) ?: [];
    }

    return $r;
}

function ch_dn_list(array $p, array $in): never
{
    $sql = 'SELECT d.*, f.vessel, f.imo FROM ch_debit_notes d JOIN ch_fleet f ON f.id = d.fleet_id';
    $list = !empty($in['fleet_id'])
        ? rows($sql . ' WHERE d.fleet_id = ? ORDER BY d.dn_date DESC, d.id DESC', [(int) $in['fleet_id']])
        : rows($sql . (!empty($in['open']) ? " WHERE d.status IN ('draft', 'sent')" : '') . ' ORDER BY d.dn_date DESC, d.id DESC LIMIT 500');
    json_response(array_map('ch_dn_decode', $list));
}

/** Posts a sent debit note to Accounts as a receivable (once); returns the note with its ledger_id. */
function ch_dn_post(array $p): never
{
    $dn = ch_dn_decode(row('SELECT * FROM ch_debit_notes WHERE id = ?', [$p['id']])) ?? api_error('Debit note bulunamadı.', 404);
    if (!izinli(current_user(), 'ch-accounts')) {
        api_error('Accounts sayfasına yetkiniz yok.', 403);
    }
    if (!empty($dn['ledger_id']) && scalar('SELECT 1 FROM ch_ledger WHERE id = ?', [$dn['ledger_id']])) {
        json_response(ent_row('ch_debit_note', (int) $dn['id']));
    }
    if ($dn['status'] === 'draft' || $dn['status'] === 'cancelled') {
        api_error('Önce debit note’u gönderildi (sent) olarak işaretleyin.');
    }
    if (!(float) $dn['total']) {
        api_error('Tutarı 0 olan debit note Accounts’a aktarılmaz (ör. EUA’lar ayni teslim edilecekse).');
    }
    $existing = scalar("SELECT id FROM ch_ledger WHERE ref = ? AND direction = 'receivable'", [$dn['dn_no']]);
    $vessel = (string) scalar('SELECT vessel FROM ch_fleet WHERE id = ?', [$dn['fleet_id']]);
    if (!$existing) {
        $rate = $dn['currency'] === 'USD' ? null : (float) setting('ch_fx_' . strtolower((string) $dn['currency']), '0');
        if ($dn['currency'] !== 'USD' && !$rate) {
            api_error("{$dn['currency']} debit note: Accounts’ta USD kuru gerekir — kaydı Accounts’ta elle açın.");
        }
        $l = ent_insert('ch_ledger', [
            'direction' => 'receivable', 'kind' => in_array($dn['kind'], ['hire', 'claim', 'bunkers'], true) ? ($dn['kind'] === 'bunkers' ? 'bunker' : $dn['kind']) : 'other',
            'account' => $dn['bill_to'], 'ref' => $dn['dn_no'], 'description' => trim("{$vessel} · debit note " . ($dn['subject'] ?: (CH_DN_KINDS[$dn['kind']] ?? ''))),
            'issue_date' => $dn['dn_date'], 'due_date' => $dn['due_date'], 'currency' => $dn['currency'], 'usd_rate' => $rate, 'amount' => $dn['total'], 'status' => 'issued',
            'payments' => $dn['status'] === 'paid' ? [['date' => $dn['paid_date'], 'amount' => (float) ($dn['paid_amount'] ?? $dn['total']), 'note' => "DN {$dn['dn_no']} paid"]] : [],
        ]);
        $existing = $l['id'];
    }
    json_response(ent_update('ch_debit_note', (int) $dn['id'], [], ['ledger_id' => (int) $existing]));
}

/** GET → next number and the last number set; PUT {last: "2026-022"} → numbering continues after it */
function ch_dn_numbering(array $p, array $in): never
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'PUT') {
        $last = trim((string) ($in['last'] ?? ''));
        if ($last !== '' && !ch_dn_parse_no($last)) {
            api_error('Numara “2026-022” biçiminde olmalı.');
        }
        $old = setting('ch_dn_last');
        setting_set('ch_dn_last', $last === '' ? null : $last);
        gecmis_log('ch_debit_note', null, 'Debit note numbering', 'ch_dn_last', 'update', $old, $last === '' ? null : $last);
    }
    json_response(['last' => setting('ch_dn_last'), 'next' => ch_dn_next_no((string) ($in['date'] ?? date('Y-m-d')))]);
}

// ---------------------------------------------------------------- PDF / Excel

function ch_dn_stamp(?string $d): string
{
    return $d && preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $d, $m) ? "{$m[3]}.{$m[2]}.{$m[1]}" : (string) $d;
}

/** Bank details text → [[label, value], …]; "LABEL: value" / "LABEL<tab>value" / "LABEL   value" lines, a following line without label continues the value */
function ch_dn_bank_rows(string $bank): array
{
    $out = [];
    foreach (preg_split('/\R/u', $bank) ?: [] as $line) {
        $line = rtrim($line);
        if (trim($line) === '') {
            continue;
        }
        if (preg_match('/^\s*([A-Za-z][A-Za-z .\/&()-]{1,40}?)\s*(?::|\t|\s{2,})\s*(.+)$/u', $line, $m)) {
            $out[] = [mb_strtoupper(trim($m[1])), trim($m[2])];
        } elseif ($out && $out[count($out) - 1][0] !== '') {
            $out[] = ['', trim($line)];
        } else {
            $out[] = ['', trim($line)];
        }
    }

    return $out;
}

function ch_dn_payload(int $id): array
{
    $dn = ch_dn_decode(row('SELECT d.*, f.vessel, f.imo FROM ch_debit_notes d JOIN ch_fleet f ON f.id = d.fleet_id WHERE d.id = ?', [$id])) ?? api_error('Debit note bulunamadı.', 404);
    $dn['file'] = preg_replace('/[\\\\\/:*?"<>|]+/', ' ', trim("{$dn['vessel']} - DEBIT NOTE {$dn['dn_no']}" . ($dn['subject'] ? " - {$dn['subject']}" : '')));

    return $dn;
}

function ch_dn_export(array $p): never
{
    $format = $p['format'];
    in_array($format, ['pdf', 'xlsx'], true) || api_error('Bilinmeyen format.');
    $dn = ch_dn_payload((int) $p['id']);
    if ($format === 'pdf') {
        $bytes = ch_dn_pdf($dn);
        $type = 'application/pdf';
    } else {
        require_once dirname(__DIR__) . '/lib/xlsx.php';
        $tmp = tempnam(sys_get_temp_dir(), 'chdn');
        xlsx_write_book($tmp, ch_dn_sheets($dn));
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);
        $type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    $name = "{$dn['file']}.{$format}";
    header('Content-Type: ' . $type);
    header('Content-Length: ' . strlen($bytes));
    header(sprintf('Content-Disposition: attachment; filename="%s"; filename*=UTF-8\'\'%s', preg_replace('/[^\x20-\x7E]/', '_', $name), rawurlencode($name)));
    echo $bytes;
    exit;
}

function ch_dn_money(?float $x, string $cur): string
{
    if ($x === null) {
        return '';
    }
    $sign = ['USD' => '$', 'EUR' => 'EUR ', 'GBP' => 'GBP ', 'TRY' => 'TRY '][$cur] ?? "{$cur} ";

    return ($x < 0 ? '-' : '') . $sign . number_format(abs($x), 2, '.', ',');
}

function ch_dn_qty(?float $x): string
{
    return $x === null ? '' : rtrim(rtrim(number_format($x, 3, '.', ','), '0'), '.');
}

function ch_dn_pdf(array $dn): string
{
    $pdf = new Pdf();
    $navy = [31, 56, 100];
    $ink = [29, 39, 51];
    $grey = [96, 110, 128];
    $blue = [221, 235, 247];
    $cur = (string) ($dn['currency'] ?? 'USD');
    [$L, $R] = [50, Pdf::W - 50];
    $y = 0;
    $ensure = function (float $need) use (&$y, $pdf): void {
        if ($y + $need > Pdf::H - 50) {
            $pdf->addPage();
            $y = 50;
        }
    };
    $fit = function (string $t, float $w, float $size, bool $bold) use ($pdf): string {
        while ($t !== '' && $pdf->width($t, $size, $bold) > $w) {
            $t = mb_substr($t, 0, -1);
        }
        return $t;
    };

    $pdf->addPage();
    $y = 56;
    // Letterhead: owners' name and address lines, centred
    $pdf->text(Pdf::W / 2, $y, mb_strtoupper((string) ($dn['owners'] ?: 'OWNERS')), 13, true, 'C', $navy);
    $y += 14;
    foreach (array_filter(array_map('trim', preg_split('/\R/u', (string) ($dn['owners_address'] ?? '')) ?: [])) as $line) {
        $pdf->text(Pdf::W / 2, $y, mb_strtoupper($line), 7.5, true, 'C', $navy);
        $y += 10;
    }
    $y += 6;
    $pdf->line($L, $y, $R, $y, 1, $navy);
    $y += 26;

    // Bill To (left) · DEBIT NOTE date / no (right)
    $top = $y;
    $pdf->text($L, $y, 'Bill To :', 8.5, true, 'L', $navy);
    $pdf->text($L + 70, $y, mb_strtoupper((string) $dn['bill_to']), 8.5, true, 'L', $navy);
    foreach (array_filter(array_map('trim', preg_split('/\R/u', (string) ($dn['bill_to_address'] ?? '')) ?: [])) as $line) {
        $y += 11;
        $pdf->text($L + 70, $y, $fit($line, 220, 7.5, false), 7.5, false, 'L', $grey);
    }
    $pdf->text($R, $top - 2, 'DEBIT NOTE', 13, true, 'R', $navy);
    $pdf->text($R - 150, $top + 14, 'Debit N Date', 8, true, 'L', $navy);
    $pdf->text($R - 70, $top + 14, ch_dn_stamp($dn['dn_date']), 8, true, 'L', $navy);
    $pdf->text($R - 150, $top + 27, 'Debit N No', 8, true, 'L', $navy);
    $pdf->text($R - 70, $top + 27, (string) $dn['dn_no'], 8, true, 'L', $navy);
    $y = max($y, $top + 27) + 24;

    // Vessel block (light blue)
    $block = array_values(array_filter([
        ['Vessel Name', trim('MV ' . $dn['vessel'])], ['IMO Number', (string) ($dn['imo'] ?? '')], ['Vessel Flag', (string) ($dn['flag'] ?? '')],
        ['Due Date', ch_dn_stamp($dn['due_date'])], ['CP Date', ch_dn_stamp($dn['cp_date'])],
        ['Delivery', (string) ($dn['delivery'] ?? '')], ['Redelivery', (string) ($dn['redelivery'] ?? '')],
    ], fn($r) => $r[1] !== ''));
    $bx = $L + 175;
    $bh = count($block) * 11 + 8;
    $pdf->rect($bx, $y - 2, $R - $bx, $bh, $blue);
    foreach ($block as $i => [$k, $v]) {
        $pdf->text($bx + 6, $y + 7 + $i * 11, "{$k} :", 7.5, true, 'L', $navy);
        $pdf->text($bx + 110, $y + 7 + $i * 11, $fit(mb_strtoupper($v), $R - $bx - 116, 7.5, true), 7.5, true, 'L', $navy);
    }
    $y += $bh + 20;

    // Table
    $cDays = $R - 140;
    $cDaily = $R - 85;
    $pdf->text($L, $y, 'Description', 8, true, 'L', $navy);
    $pdf->text($cDays, $y, 'Day/s', 8, true, 'R', $navy);
    $pdf->text($cDaily, $y, 'Daily', 8, true, 'R', $navy);
    $pdf->text($R, $y, "Amount ({$cur})", 8, true, 'R', $navy);
    $y += 5;
    $pdf->line($L, $y, $R, $y, 0.8, $navy);
    $y += 20;
    $pdf->text($L, $y, 'MV ' . mb_strtoupper((string) $dn['vessel']), 8.5, true, 'L', $navy);
    $y += 20;
    foreach ($dn['items'] as $it) {
        $desc = (string) ($it['desc'] ?? '');
        if ($it['type'] === 'heading') {
            $ensure(22);
            $y += 4;
            $pdf->text($L, $y, $fit(mb_strtoupper($desc), $R - $L, 8.5, true), 8.5, true, 'L', $navy);
            $y += 13;
            continue;
        }
        if ($it['type'] === 'note') {
            foreach ($pdf->wrap(mb_strtoupper($desc), $cDays - $L - 40, 6.5) as $line) {
                $ensure(10);
                $pdf->text($L, $y, $line, 6.5, false, 'L', $navy);
                $y += 9;
            }
            $y += 2;
            continue;
        }
        $lines = $pdf->wrap(mb_strtoupper($desc), $cDays - $L - 50, 7.5, true);
        $ensure(12 * count($lines));
        foreach ($lines as $i => $line) {
            $pdf->text($L, $y, $line, 7.5, true, 'L', $navy);
            if ($i === 0) {
                $days = $it['days'] ?? null;
                $pdf->text($cDays, $y, $days === null ? '' : trim(ch_dn_qty((float) $days) . ' ' . ($it['unit'] ?? '')), 7.5, true, 'R', $navy);
                $pdf->text($cDaily, $y, ($it['daily'] ?? null) === null ? '' : number_format((float) $it['daily'], 2, '.', ','), 7.5, true, 'R', $navy);
                $v = $it['value'] ?? $it['amount'] ?? (isset($it['days'], $it['daily']) ? (float) $it['days'] * (float) $it['daily'] : null);
                $pdf->text($R, $y, ch_dn_money($v === null ? null : (float) $v, $cur), 8, true, 'R', $navy);
            }
            $y += 12;
        }
    }
    $ensure(60);
    $y += 34;
    $pdf->text($R - 170, $y, 'SUB TOTAL', 8.5, true, 'L', $navy);
    $pdf->text($R, $y, ch_dn_money((float) $dn['total'], $cur), 8.5, true, 'R', $navy);
    $y += 5;
    $pdf->line($R - 170, $y, $R, $y, 0.8, $navy);

    // Remarks
    if (trim((string) ($dn['remarks'] ?? '')) !== '') {
        $y += 24;
        foreach (preg_split('/\R/u', (string) $dn['remarks']) ?: [] as $para) {
            foreach ($para === '' ? [''] : $pdf->wrap($para, $R - $L, 7.5) as $line) {
                $ensure(11);
                $pdf->text($L, $y, $line, 7.5, false, 'L', $grey);
                $y += 10;
            }
        }
    }

    // Bank details
    $bank = ch_dn_bank_rows((string) ($dn['bank'] ?? ''));
    if ($bank) {
        $y = max($y + 50, 560);
        $ensure(24 + 13 * count($bank));
        $pdf->text($L, $y, "{$cur} BANK ACCOUNT DETAILS", 6.5, true, 'L', $navy);
        $y += 5;
        $pdf->line($L, $y, $L + 330, $y, 0.6, $navy);
        foreach ($bank as [$k, $v]) {
            $y += 12;
            $pdf->text($L, $y, $k, 6.5, true, 'L', $navy);
            $pdf->text($L + 110, $y, $fit(mb_strtoupper($v), 300, 6.5, true), 6.5, true, 'L', $navy);
            $pdf->line($L, $y + 3, $L + 330, $y + 3, 0.3, [190, 200, 215]);
        }
    }
    $pdf->eachPage(function (Pdf $p, int $i, int $total) use ($R, $grey): void {
        if ($total > 1) {
            $p->text($R, Pdf::H - 24, "Page {$i} of {$total}", 7, false, 'R', $grey);
        }
    });

    return $pdf->output();
}

/** Excel in the same layout; the amount of a Day/s × Daily line is a formula, the sub total a SUM. */
function ch_dn_sheets(array $dn): array
{
    $cur = (string) ($dn['currency'] ?? 'USD');
    $t = fn(string $v, string $s = '') => ['v' => $v, 's' => $s];
    $rows = [[$t(mb_strtoupper((string) ($dn['owners'] ?: 'OWNERS')), 'title')]];
    foreach (array_filter(array_map('trim', preg_split('/\R/u', (string) ($dn['owners_address'] ?? '')) ?: [])) as $line) {
        $rows[] = [$t(mb_strtoupper($line), 'dim')];
    }
    $rows[] = [];
    $addr = array_values(array_filter(array_map('trim', preg_split('/\R/u', (string) ($dn['bill_to_address'] ?? '')) ?: [])));
    $rows[] = [$t('Bill To :', 'bold'), $t(mb_strtoupper((string) $dn['bill_to']), 'bold'), '', $t('DEBIT NOTE', 'bold')];
    $rows[] = ['', $addr[0] ?? '', '', $t('Debit N Date', 'bold'), ($s = xlsx_serial($dn['dn_date'])) === null ? '' : ['v' => $s, 's' => 'date']];
    $rows[] = ['', $addr[1] ?? '', '', $t('Debit N No', 'bold'), (string) $dn['dn_no']];
    foreach (array_slice($addr, 2) as $line) {
        $rows[] = ['', $line];
    }
    $rows[] = [];
    foreach ([['Vessel Name', 'MV ' . $dn['vessel']], ['IMO Number', (string) ($dn['imo'] ?? '')], ['Vessel Flag', (string) ($dn['flag'] ?? '')],
        ['Due Date', ch_dn_stamp($dn['due_date'])], ['CP Date', ch_dn_stamp($dn['cp_date'])], ['Delivery', (string) ($dn['delivery'] ?? '')], ['Redelivery', (string) ($dn['redelivery'] ?? '')]] as [$k, $v]) {
        if ($v !== '') {
            $rows[] = ['', '', $t("{$k} :", 'bold'), mb_strtoupper($v)];
        }
    }
    $rows[] = [];
    $rows[] = [$t('Description', 'head'), '', '', $t('Day/s', 'head_r'), $t('Daily', 'head_r'), $t("Amount ({$cur})", 'head_r')];
    $rows[] = [$t('MV ' . mb_strtoupper((string) $dn['vessel']), 'bold')];
    $first = count($rows) + 1;
    foreach ($dn['items'] as $it) {
        $n = count($rows) + 1;
        if ($it['type'] === 'heading') {
            $rows[] = [$t(mb_strtoupper((string) $it['desc']), 'bold')];
        } elseif ($it['type'] === 'note') {
            $rows[] = [$t(mb_strtoupper((string) $it['desc']), 'dim')];
        } else {
            $days = $it['days'] ?? null;
            $daily = $it['daily'] ?? null;
            $fixed = ($it['amount'] ?? null) !== null;
            $f = !$fixed && $days !== null && $daily !== null ? "D{$n}*E{$n}" : null;
            $rows[] = [mb_strtoupper((string) $it['desc']), '', '', $days === null ? '' : ['v' => (float) $days, 's' => 'qty'], $daily === null ? '' : ['v' => (float) $daily, 's' => 'money'],
                ['v' => (float) ($it['value'] ?? $it['amount'] ?? 0), 's' => 'money', 'f' => $f]];
        }
    }
    $last = count($rows);
    $rows[] = [];
    $rows[] = ['', '', '', '', $t('SUB TOTAL', 'bold'), ['v' => (float) $dn['total'], 's' => 'total_money', 'f' => "SUM(F{$first}:F{$last})"]];
    if (trim((string) ($dn['remarks'] ?? '')) !== '') {
        $rows[] = [];
        foreach (preg_split('/\R/u', (string) $dn['remarks']) ?: [] as $line) {
            $rows[] = [$t($line, 'dim')];
        }
    }
    $bank = ch_dn_bank_rows((string) ($dn['bank'] ?? ''));
    if ($bank) {
        $rows[] = [];
        $rows[] = [$t("{$cur} BANK ACCOUNT DETAILS", 'bold')];
        foreach ($bank as [$k, $v]) {
            $rows[] = [$t($k, 'bold'), '', mb_strtoupper($v)];
        }
    }

    return [['name' => 'DEBIT NOTE', 'rows' => $rows, 'cols' => [28, 26, 22, 14, 14, 18]]];
}

function module_routes_chartering_debit(): void
{
    route('GET', '/api/chartering/debit-notes', 'ch_dn_list', 'ch-fleet');
    route('GET', '/api/chartering/debit-notes/numbering', 'ch_dn_numbering', 'ch-fleet');
    route('PUT', '/api/chartering/debit-notes/numbering', 'ch_dn_numbering', 'ch-fleet');
    route('GET', '/api/chartering/debit-notes/{id}', fn($p) => json_response(ent_row('ch_debit_note', (int) $p['id']) ?? api_error('Debit note bulunamadı.', 404)), 'ch-fleet');
    route('GET', '/api/chartering/debit-notes/{id}/{format}', 'ch_dn_export', 'ch-fleet');
    route('POST', '/api/chartering/debit-notes/{id}/post', 'ch_dn_post', 'ch-fleet');
    crud_routes('ch_debit_note', '/api/chartering/debit-notes');
}
