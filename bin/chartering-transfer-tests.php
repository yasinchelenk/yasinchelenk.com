<?php

declare(strict_types=1);

// Chartering Desk · Data transfer: export from one database, import into another, then compare every table row by row.
// Two temporary storages (source = full site, target = a second install that already has its own data).
// php bin/chartering-transfer-tests.php

$root = dirname(__DIR__);

// Child mode: one side of the transfer runs in its own process (db() keeps one connection per process)
if (($argv[1] ?? '') === '--child') {
    [, , $mode, $storage, $file] = $argv;
    putenv("PANEL_STORAGE={$storage}");
    require $root . '/app/helpers.php';
    require $root . '/app/panel/bootstrap.php';
    db();
    try {
        if ($mode === 'seed-source' || $mode === 'seed-target') {
            seed_sample(db(), $mode === 'seed-source' ? 7 : 2, $mode === 'seed-source' ? 'S' : 'T');
            if ($mode === 'seed-source') {
                @mkdir("{$storage}/sof-files", 0775, true);
                file_put_contents("{$storage}/sof-files/abc123.pdf", "%PDF-1.4\n" . random_bytes(5000));
                file_put_contents("{$storage}/sof-files/logo.png", random_bytes(300));
                setting_set('ch_lh_name', 'OSC CHARTERING LTD');
                setting_set('ch_lh_logo', 'logo.png');
                setting_set('firma_ad', 'NETSHIP (ops — must not travel)');
                q("INSERT INTO gecmis (at, actor, actor_name, entity, entity_id, label, field, action, old_value, new_value) VALUES
                   ('2026-11-01 10:00:00', 1, 'Yasin Çelenk', 'ch_fleet', '1', 'BOSTON TRADER', 'hire_rate', 'update', '15000', '18000'),
                   ('2026-11-01 10:01:00', 1, 'Yasin Çelenk', 'transit', '9', 'OPS ROW', 'x', 'update', 'a', 'b')");
                q("INSERT INTO cell_notes (entity, entity_id, field, note, author) VALUES ('ch_fleet', '1', 'hire_rate', 'Addendum 2 · yeni hire', 'Yasin'), ('transit', '9', 'x', 'ops note', 'Yasin')");
            } else {
                q("INSERT INTO gecmis (at, actor, actor_name, entity, entity_id, label, field, action) VALUES ('2026-12-01 09:00:00', 1, 'Target', 'ch_fleet', '1', 'OLD', 'x', 'update')");
                setting_set('ch_lh_name', 'old target name');
            }
            echo 'ok';
        } elseif ($mode === 'export') {
            $s = ch_transfer_build($file);
            echo json_encode($s);
        } elseif ($mode === 'preview') {
            $id = bin2hex(random_bytes(8));
            copy($file, ch_transfer_dir() . "/in-{$id}.ndjson.gz");
            echo json_encode(ch_transfer_preview($id));
        } elseif ($mode === 'import') {
            echo json_encode(ch_transfer_import($file));
        }
    } catch (Throwable $e) {
        echo json_encode(['error' => $e->getMessage()]);
    }
    exit;
}

/** Every chartering table gets rows of every column type; parents first so foreign keys hold. */
function seed_sample(PDO $pdo, int $n, string $tag): void
{
    $tables = ch_transfer_tables($pdo);
    $fks = [];
    foreach ($tables as $t) {
        foreach ($pdo->query("PRAGMA foreign_key_list({$t})")->fetchAll() as $f) {
            $fks[$t][$f['from']] = $f['table'];
        }
    }
    $done = [];
    $order = [];
    while (count($order) < count($tables)) {
        foreach ($tables as $t) {
            if (isset($done[$t])) {
                continue;
            }
            $deps = array_filter($fks[$t] ?? [], fn($p) => $p !== $t && in_array($p, $tables, true));
            if (array_diff($deps, array_keys($done)) === []) {
                $done[$t] = true;
                $order[] = $t;
            }
        }
    }
    foreach ($order as $t) {
        $info = $pdo->query("PRAGMA table_info({$t})")->fetchAll();
        $start = (int) $pdo->query("SELECT COALESCE(MAX(rowid), 0) FROM {$t}")->fetchColumn();
        for ($i = 1; $i <= $n; $i++) {
            $row = [];
            foreach ($info as $c) {
                $name = $c['name'];
                $type = strtoupper((string) $c['type']);
                if ($c['pk'] && str_contains($type, 'INT')) {
                    $row[$name] = $start + $i;
                    continue;
                }
                if (isset($fks[$t][$name])) {
                    $row[$name] = $fks[$t][$name] === 'vessels' ? null : 1 + ($i % max(1, (int) $pdo->query("SELECT COUNT(*) FROM {$fks[$t][$name]}")->fetchColumn()));
                    if ($row[$name] !== null) {
                        $row[$name] = (int) $pdo->query("SELECT id FROM {$fks[$t][$name]} ORDER BY id LIMIT 1 OFFSET " . ($i % (int) $pdo->query("SELECT COUNT(*) FROM {$fks[$t][$name]}")->fetchColumn()))->fetchColumn();
                    }
                    continue;
                }
                $row[$name] = match (true) {
                    $i === 3 && !$c['notnull'] => null,
                    str_contains($type, 'INT') => $i * 7 + ($tag === 'S' ? 1000 : 0),
                    str_contains($type, 'REAL') || str_contains($type, 'NUM') => $i * 1.25 + 0.1 + ($i === 2 ? 1e-7 : 0),
                    default => "{$tag}{$start}-{$i} {$name} ÇĞİÖŞÜ çğıöşü “q” 'a' \\ ✓ \n line2" . ($name === 'data' ? json_encode(['x' => $i, 'y' => [1.0, 'ş']]) : ''),
                };
            }
            if ($t === 'ch_watch_events' || $t === 'ch_voyage_milestones') {
                // untyped / numeric strings
                foreach ($row as $k => $v) {
                    if ($k === 'note' && $i === 4) {
                        $row[$k] = 42;
                    }
                }
            }
            $cols = array_keys($row);
            $stmt = $pdo->prepare("INSERT INTO {$t} (" . implode(',', array_map(fn($c) => "\"{$c}\"", $cols)) . ') VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')');
            foreach (array_values($row) as $k => $v) {
                $stmt->bindValue($k + 1, $v, match (true) { $v === null => PDO::PARAM_NULL, is_int($v) => PDO::PARAM_INT, default => PDO::PARAM_STR });
            }
            try {
                $stmt->execute();
            } catch (PDOException $e) {
                fwrite(STDERR, "seed {$t}: {$e->getMessage()}\n");
            }
        }
    }
    // A real BLOB and a REAL stored as such, to check storage classes survive
    $pdo->exec("UPDATE ch_kb SET data = X'00ff10' WHERE rowid = (SELECT MIN(rowid) FROM ch_kb)");
}

function child(string $mode, string $storage, string $file = ''): array
{
    $out = (string) shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__FILE__) . " --child {$mode} " . escapeshellarg($storage) . ' ' . escapeshellarg($file));
    $j = json_decode($out, true);

    return is_array($j) ? $j : ['raw' => $out];
}

$pass = 0;
$fail = 0;
function eq(mixed $got, mixed $want, string $label): void
{
    global $pass, $fail;
    $ok = $got === $want;
    $ok ? $pass++ : $fail++;
    echo ($ok ? '  ✓ ' : '  ✗ ') . $label . ($ok ? '' : '  — got ' . json_encode($got, JSON_UNESCAPED_UNICODE) . ' want ' . json_encode($want, JSON_UNESCAPED_UNICODE)) . "\n";
}

/** Rows with storage classes, ordered by rowid */
function dump(string $db, string $table, array $skip = []): array
{
    $p = new PDO("sqlite:{$db}");
    $cols = array_values(array_diff(array_column($p->query("PRAGMA table_info({$table})")->fetchAll(PDO::FETCH_ASSOC), 'name'), $skip));
    $sel = implode(', ', array_map(fn($c) => "\"{$c}\", typeof(\"{$c}\")", $cols));

    return $p->query("SELECT {$sel} FROM {$table} ORDER BY rowid")->fetchAll(PDO::FETCH_NUM);
}

$base = sys_get_temp_dir() . '/ch-transfer-' . bin2hex(random_bytes(4));
$src = "{$base}/source";
$dst = "{$base}/target";
@mkdir($src, 0775, true);
@mkdir($dst, 0775, true);
$file = "{$base}/export.ndjson.gz";

echo "Seed\n";
eq(child('seed-source', $src)['raw'] ?? null, 'ok', 'source seeded');
eq(child('seed-target', $dst)['raw'] ?? null, 'ok', 'target seeded with its own (older) data');

echo "Export\n";
$sum = child('export', $src, $file);
eq(isset($sum['tables']['ch_fleet']), true, 'export summary lists ch_fleet');
eq(isset($sum['tables']['ch_vessel_specs']), false, 'unused ch_vessel_specs is not exported');
eq($sum['files'] ?? null, 2, 'two SOF files exported');
eq($sum['gecmis'] ?? null, 1, 'only the chartering History row is exported');
eq($sum['notes'] ?? null, 1, 'only the chartering cell note is exported');

echo "Preview\n";
$pv = child('preview', $dst, $file);
eq($pv['blockers'] ?? null, [], 'no blockers');
eq(($pv['tables'][0]['source'] ?? 0) > 0, true, 'per-table counts');

echo "Corrupt file is refused and changes nothing\n";
$bad = "{$base}/bad.ndjson.gz";
$lines = explode("\n", gzdecode((string) file_get_contents($file)));
$cut = $lines;
foreach ($cut as $i => $l) {
    if (str_contains($l, '"t":"rows","name":"ch_fleet"')) {
        $row = json_decode($l, true);
        array_pop($row['rows']);   // one vessel row lost in transit
        $cut[$i] = json_encode($row, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
        break;
    }
}
file_put_contents($bad, gzencode(implode("\n", $cut)));
$before = dump("{$dst}/panel.sqlite", 'ch_fleet');
$r = child('import', $dst, $bad);
eq(str_contains($r['error'] ?? '', 'ch_fleet'), true, 'one missing row → error: ' . ($r['error'] ?? ''));
eq(dump("{$dst}/panel.sqlite", 'ch_fleet'), $before, 'target unchanged');
$trunc = "{$base}/trunc.ndjson.gz";
file_put_contents($trunc, gzencode(implode("\n", array_slice($lines, 0, -3))));
$r = child('import', $dst, $trunc);
eq(isset($r['error']), true, 'truncated file → error: ' . ($r['error'] ?? ''));

echo "Import\n";
$r = child('import', $dst, $file);
eq($r['error'] ?? null, null, 'import ok');
eq(array_filter($r['tables'] ?? [], fn($t) => !$t['ok']), [], 'every table verified');
eq(is_file("{$dst}/backups/" . ($r['backup'] ?? 'x')), true, 'target backed up before import');

echo "Compare source and target, table by table (values and storage classes)\n";
$p = new PDO("sqlite:{$src}/panel.sqlite");
$tables = $p->query("SELECT name FROM sqlite_master WHERE type='table' AND substr(name,1,3)='ch_' ORDER BY name")->fetchAll(PDO::FETCH_COLUMN);
$bad = [];
$total = 0;
foreach ($tables as $t) {
    if (in_array($t, ['ch_vessel_specs', 'ch_holidays_new'], true)) {
        continue;
    }
    $a = dump("{$src}/panel.sqlite", $t);
    $b = dump("{$dst}/panel.sqlite", $t);
    $total += count($a);
    if ($a !== $b) {
        $bad[] = $t;
    }
}
eq($bad, [], count($tables) - 1 . " tables, {$total} rows identical");
$q = fn(string $db, string $sql) => (new PDO("sqlite:{$db}"))->query($sql)->fetchAll(PDO::FETCH_NUM);
eq($q("{$dst}/panel.sqlite", "SELECT key, value FROM settings WHERE key IN ('ch_lh_name', 'ch_lh_logo', 'firma_ad') ORDER BY key"),
    [['ch_lh_logo', 'logo.png'], ['ch_lh_name', 'OSC CHARTERING LTD'], ['firma_ad', (string) $q("{$dst}/panel.sqlite", "SELECT value FROM settings WHERE key='firma_ad'")[0][0]]],
    'ch_ settings copied, panel settings untouched');
eq($q("{$dst}/panel.sqlite", "SELECT value FROM settings WHERE key='firma_ad'")[0][0] !== 'NETSHIP (ops — must not travel)', true, 'ops company name did not travel');
eq($q("{$dst}/panel.sqlite", "SELECT actor_name, entity, old_value, new_value FROM gecmis WHERE substr(entity,1,3)='ch_' ORDER BY id"),
    [['Yasin Çelenk', 'ch_fleet', '15000', '18000']], 'History: target’s old chartering rows replaced by the source’s');
eq($q("{$dst}/panel.sqlite", "SELECT count(*) FROM gecmis WHERE entity='transit'")[0][0], 0, 'ops History did not travel');
eq($q("{$dst}/panel.sqlite", "SELECT note FROM cell_notes ORDER BY id"), [['Addendum 2 · yeni hire']], 'cell notes');
eq(hash_file('sha256', "{$src}/sof-files/abc123.pdf"), hash_file('sha256', "{$dst}/sof-files/abc123.pdf"), 'SOF attachment identical');
eq($q("{$dst}/panel.sqlite", 'PRAGMA foreign_key_check'), [], 'no broken links');
eq($q("{$dst}/panel.sqlite", "SELECT typeof(data) FROM ch_kb ORDER BY rowid LIMIT 1")[0][0], 'blob', 'BLOB stays BLOB');

echo "Second import of the same file is idempotent\n";
$r2 = child('import', $dst, $file);
eq($r2['error'] ?? null, null, 'second import ok');
eq($r2['files_same'] ?? null, 2, 'files already there are not rewritten');
eq($q("{$dst}/panel.sqlite", "SELECT count(*) FROM gecmis WHERE substr(entity,1,3)='ch_'")[0][0], 1, 'History not duplicated');

shell_exec('rm -rf ' . escapeshellarg($base));
echo "\n{$pass} passed, {$fail} failed\n";
exit($fail ? 1 : 0);
