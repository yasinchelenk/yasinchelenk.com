<?php

declare(strict_types=1);

/**
 * CHARTERING · Claims: one file per claim or P&I case — cargo claims, off-hire / performance disputes, hire or
 * demurrage disputes, damage, bunker quality — with the parties, P&I club and its reference, amounts, the time bar
 * (and what it is based on), the next action and a timeline of mails, calls, notes and documents.
 * Time bars and next actions go to the deadline centre (chartering_fixtures.php → ch_deadlines).
 */

const CH_CLAIM_FIELDS = [
    'ref' => 'text', 'title' => 'text',
    'kind' => 'enum:cargo|demurrage|offhire|performance|hire|damage|bunker|pi|charterparty|other',
    'our_side' => 'enum:claimant|respondent|notify', 'fleet_id' => 'int', 'vessel' => 'upper', 'fixture_id' => 'int',
    'counterparty' => 'text', 'counterparty_ref' => 'text', 'pi_club' => 'text', 'pi_ref' => 'text', 'pi_notified' => 'date',
    'incident_date' => 'date', 'notified_date' => 'date', 'time_bar' => 'date', 'time_bar_basis' => 'text',
    'currency' => 'enum:USD|EUR|GBP|TRY', 'amount' => 'num', 'settled_amount' => 'num',
    'status' => 'enum:open|notified|under_review|negotiating|settled|rejected|withdrawn|closed',
    'next_action' => 'text', 'next_due' => 'date', 'documents' => 'text', 'notes' => 'text',
];

const CH_CLAIM_EVENT_FIELDS = [
    'claim_id' => 'int', 'at' => 'datetime', 'kind' => 'enum:mail_in|mail_out|call|note|document|payment|deadline', 'text' => 'text', 'link' => 'text',
];

function chartering_migrate_142(PDO $pdo): void
{
    $type = fn(string $t) => $t === 'num' ? 'REAL' : ($t === 'int' ? 'INTEGER' : 'TEXT');
    $cols = fn(array $f, array $skip) => implode(",\n", array_map(fn($k) => "{$k} " . $type($f[$k]), array_diff(array_keys($f), $skip)));
    $pdo->exec("CREATE TABLE IF NOT EXISTS ch_claims (id INTEGER PRIMARY KEY, fleet_id INTEGER REFERENCES ch_fleet(id) ON DELETE SET NULL,\n"
        . $cols(CH_CLAIM_FIELDS, ['fleet_id']) . ",\ncreated_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT)");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ch_claim_events (id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL REFERENCES ch_claims(id) ON DELETE CASCADE,\n"
        . $cols(CH_CLAIM_EVENT_FIELDS, ['claim_id']) . ",\ncreated_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT)");
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_ch_claim_events ON ch_claim_events(claim_id, at)');
}

const CH_CLAIM_OPEN = "status NOT IN ('settled', 'rejected', 'withdrawn', 'closed')";

entity_define('ch_claim', [
    'table'  => 'ch_claims',
    'page'   => 'ch-claims',
    'undo'   => true,
    'label'  => fn($r) => trim(($r['ref'] ?? '') . ' · ' . ($r['vessel'] ? "{$r['vessel']} · " : '') . mb_substr((string) ($r['title'] ?? ''), 0, 60)),
    'fields' => CH_CLAIM_FIELDS,
    'load'   => fn(int $id) => row('SELECT c.*, (SELECT COUNT(*) FROM ch_claim_events e WHERE e.claim_id = c.id) AS events,
        (SELECT MAX(at) FROM ch_claim_events e WHERE e.claim_id = c.id) AS last_event FROM ch_claims c WHERE c.id = ?', [$id]),
    'prepare' => function (array $d, ?array $before): array {
        $m = array_merge($before ?? [], $d);
        if (trim((string) ($m['title'] ?? '')) === '') {
            api_error('Dosyaya bir başlık verin (ör. “Cargo shortage Poti” / “Off-hire dispute”).');
        }
        if (!empty($m['fleet_id'])) {
            $vessel = scalar('SELECT vessel FROM ch_fleet WHERE id = ?', [$m['fleet_id']]);
            $vessel === null && api_error('Gemi bulunamadı (Fleet).');
            if (array_key_exists('fleet_id', $d) && empty($d['vessel'])) {
                $d['vessel'] = $vessel;
            }
        }
        if (!empty($m['fixture_id']) && !scalar('SELECT 1 FROM ch_fixtures WHERE id = ?', [$m['fixture_id']])) {
            api_error('Fixture bulunamadı.');
        }
        if (!$before && empty($d['ref'])) {
            $year = date('Y');
            $n = (int) scalar("SELECT COALESCE(MAX(CAST(substr(ref, 9) AS INTEGER)), 0) FROM ch_claims WHERE ref LIKE ?", ["CL-{$year}-%"]);
            $d['ref'] = sprintf('CL-%s-%03d', $year, $n + 1);
        }
        if (array_key_exists('ref', $d) && $d['ref'] !== null && scalar('SELECT 1 FROM ch_claims WHERE ref = ? AND id <> ?', [$d['ref'], $before['id'] ?? 0])) {
            api_error("{$d['ref']} zaten var.");
        }
        return $d + ($before ? [] : ['status' => 'open', 'kind' => 'other', 'our_side' => 'respondent', 'currency' => 'USD']);
    },
    'before_delete' => function (array $row): void {
        $GLOBALS['ch_claim_deleting'] = (int) $row['id'];
        foreach (rows('SELECT id FROM ch_claim_events WHERE claim_id = ?', [$row['id']]) as $e) {
            ent_delete('ch_claim_event', (int) $e['id']);
        }
        $GLOBALS['ch_claim_deleting'] = null;
    },
]);

entity_define('ch_claim_event', [
    'table'  => 'ch_claim_events',
    'page'   => 'ch-claims',
    'undo'   => true,
    'label'  => fn($r) => trim(((string) scalar('SELECT ref FROM ch_claims WHERE id = ?', [$r['claim_id']])) . ' · ' . ($r['kind'] ?? '')),
    'fields' => CH_CLAIM_EVENT_FIELDS,
    'prepare' => function (array $d, ?array $before): array {
        $m = array_merge($before ?? [], $d);
        if (empty($m['claim_id']) || !scalar('SELECT 1 FROM ch_claims WHERE id = ?', [$m['claim_id']])) {
            api_error('Claim dosyası bulunamadı.');
        }
        if ($before && array_key_exists('claim_id', $d) && (int) $d['claim_id'] !== (int) $before['claim_id']) {
            api_error('Kayıt başka bir dosyaya taşınamaz.');
        }
        if (trim((string) ($m['text'] ?? '')) === '') {
            api_error('Açıklama boş olamaz.');
        }
        if (array_key_exists('link', $d) && $d['link'] !== null && !preg_match('#^https://#i', (string) $d['link'])) {
            api_error('Bağlantı https:// ile başlamalı.');
        }
        return $d + ($before ? [] : ['at' => date('Y-m-d H:i'), 'kind' => 'note']);
    },
    // The file shows when it last moved (list column); a claim being deleted is left alone
    'after' => function (string $action, array $row): void {
        if (($GLOBALS['ch_claim_deleting'] ?? null) === (int) $row['claim_id']) {
            return;
        }
        feed('ch_claim', 'update', ent_row('ch_claim', (int) $row['claim_id']), (int) $row['claim_id'], ['events']);
    },
]);

/** ?status=open (default) | closed | all · ?fleet_id= */
function ch_claims_list(array $p, array $in): never
{
    $status = (string) ($in['status'] ?? 'open');
    $where = $status === 'open' ? [CH_CLAIM_OPEN] : ($status === 'closed' ? ['NOT (' . CH_CLAIM_OPEN . ')'] : []);
    $args = [];
    if (!empty($in['fleet_id'])) {
        $where[] = 'c.fleet_id = ?';
        $args[] = (int) $in['fleet_id'];
    }
    json_response(rows('SELECT c.*, (SELECT COUNT(*) FROM ch_claim_events e WHERE e.claim_id = c.id) AS events,
        (SELECT MAX(at) FROM ch_claim_events e WHERE e.claim_id = c.id) AS last_event FROM ch_claims c'
        . ($where ? ' WHERE ' . implode(' AND ', str_replace('status', 'c.status', $where)) : '') . " ORDER BY COALESCE(c.time_bar, '9999'), c.ref DESC LIMIT 500", $args));
}

function module_routes_chartering_claims(): void
{
    route('GET', '/api/chartering/claims', 'ch_claims_list', 'ch-claims');
    route('GET', '/api/chartering/claims/{id}', fn($p) => json_response(ent_row('ch_claim', (int) $p['id']) ?? api_error('Dosya bulunamadı.', 404)), 'ch-claims');
    route('GET', '/api/chartering/claims/{id}/events', fn($p) => json_response(rows('SELECT * FROM ch_claim_events WHERE claim_id = ? ORDER BY at DESC, id DESC', [$p['id']])), 'ch-claims');
    crud_routes('ch_claim', '/api/chartering/claims');
    crud_routes('ch_claim_event', '/api/chartering/claim-events');
}
