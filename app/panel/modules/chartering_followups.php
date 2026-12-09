<?php

declare(strict_types=1);

/**
 * CHARTERING · Follow-ups: mails that are waiting for our answer or action ("please advise…", "kindly confirm…",
 * a charterer asking for a fresh update). The morning mail run adds them (one per message, by Internet message id) and
 * closes them once a reply is found in Sent Items; the desk can add, snooze or close them by hand.
 * Shown at the top of Fleet and in the deadline centre (by their due date).
 */

const CH_FOLLOWUP_FIELDS = [
    'subject' => 'text', 'from_name' => 'text', 'from_email' => 'text', 'received_at' => 'datetime', 'fleet_id' => 'int',
    'ask' => 'text', 'due' => 'date', 'priority' => 'enum:normal|high', 'status' => 'enum:open|done|dismissed',
    'snooze_until' => 'date', 'done_at' => 'datetime', 'done_note' => 'text', 'mail_link' => 'text', 'message_id' => 'text', 'conversation_id' => 'text',
    'source' => 'enum:mail|manual', 'notes' => 'text',
];

function chartering_migrate_141(PDO $pdo): void
{
    $type = fn(string $t) => $t === 'int' ? 'INTEGER' : 'TEXT';
    $cols = implode(",\n", array_map(fn($k) => "{$k} " . $type(CH_FOLLOWUP_FIELDS[$k]), array_diff(array_keys(CH_FOLLOWUP_FIELDS), ['fleet_id'])));
    $pdo->exec("CREATE TABLE IF NOT EXISTS ch_followups (id INTEGER PRIMARY KEY, fleet_id INTEGER REFERENCES ch_fleet(id) ON DELETE SET NULL,\n{$cols},\n"
        . 'created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_ch_followups_status ON ch_followups(status, due)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_ch_followups_msg ON ch_followups(message_id)');
}

entity_define('ch_followup', [
    'table'  => 'ch_followups',
    'page'   => 'ch-fleet',
    'undo'   => true,
    'label'  => fn($r) => 'Follow-up · ' . mb_substr((string) ($r['subject'] ?? $r['ask'] ?? ''), 0, 80),
    'fields' => CH_FOLLOWUP_FIELDS,
    'prepare' => function (array $d, ?array $before): array {
        $m = array_merge($before ?? [], $d);
        if (trim((string) ($m['subject'] ?? '')) === '' && trim((string) ($m['ask'] ?? '')) === '') {
            api_error('Konu ya da istenen iş gerekli.');
        }
        if (!empty($m['fleet_id']) && !scalar('SELECT 1 FROM ch_fleet WHERE id = ?', [$m['fleet_id']])) {
            api_error('Gemi bulunamadı (Fleet).');
        }
        if (!$before && !empty($m['message_id'])) {
            $dup = scalar('SELECT id FROM ch_followups WHERE message_id = ?', [$m['message_id']]);
            $dup && api_error('Bu mail zaten takipte.', 409, ['id' => (int) $dup]);
        }
        if (array_key_exists('mail_link', $d) && $d['mail_link'] !== null && !preg_match('#^https://#i', (string) $d['mail_link'])) {
            api_error('Mail bağlantısı https:// ile başlamalı.');
        }
        if (in_array($d['status'] ?? null, ['done', 'dismissed'], true) && empty($m['done_at'])) {
            $d['done_at'] = date('Y-m-d H:i');
        }
        if (($d['status'] ?? null) === 'open' && $before && $before['status'] !== 'open') {
            $d['done_at'] = null;
        }
        return $d + ($before ? [] : ['status' => 'open', 'priority' => 'normal', 'source' => 'manual']);
    },
]);

/** ?status=open (default) | done | all · ?fleet_id= */
function ch_followups_list(array $p, array $in): never
{
    $status = (string) ($in['status'] ?? 'open');
    $where = [];
    $args = [];
    if ($status !== 'all') {
        $where[] = $status === 'done' ? "f.status IN ('done', 'dismissed')" : 'f.status = ?';
        if ($status !== 'done') {
            $args[] = $status;
        }
    }
    if (!empty($in['fleet_id'])) {
        $where[] = 'f.fleet_id = ?';
        $args[] = (int) $in['fleet_id'];
    }
    $order = $status === 'open' ? "CASE f.priority WHEN 'high' THEN 0 ELSE 1 END, COALESCE(f.due, '9999'), f.received_at" : 'COALESCE(f.done_at, f.received_at) DESC';
    json_response(rows('SELECT f.*, v.vessel FROM ch_followups f LEFT JOIN ch_fleet v ON v.id = f.fleet_id' . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
        . " ORDER BY {$order}, f.id LIMIT 500", $args));
}

function module_routes_chartering_followups(): void
{
    route('GET', '/api/chartering/followups', 'ch_followups_list', 'ch-fleet');
    crud_routes('ch_followup', '/api/chartering/followups');
}
