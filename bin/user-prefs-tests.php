<?php

declare(strict_types=1);

// Chartering · per-user screen preferences (modules/chartering_prefs.php): each user's Fleet layout is their own,
// Data transfer does not carry them, deleting a user deletes theirs.
// php bin/user-prefs-tests.php

$root = dirname(__DIR__);
$tmp = sys_get_temp_dir() . '/user-prefs-' . bin2hex(random_bytes(4));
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

$layout = [['id' => 'timeline', 'hidden' => false], ['id' => 'stats', 'hidden' => true]];
eq(ch_pref_save(1, 'fleet.overview', $layout), null, 'user 1 saves a layout');
eq(ch_pref_save(2, 'fleet.overview', [['id' => 'calls']]), null, 'user 2 saves another');
eq(ch_prefs_of(1)['fleet.overview'], $layout, 'user 1 gets theirs back');
eq(ch_prefs_of(2)['fleet.overview'], [['id' => 'calls']], 'user 2 gets theirs');
eq(ch_prefs_of(3), [], 'user 3 has none (default layout)');
eq(ch_pref_save(12, 'fleet.overview', ['x']) . '|' . json_encode(ch_prefs_of(1)), '|' . json_encode(['fleet.overview' => $layout]), 'user 12 does not leak into user 1 (prefix ends with ":")');
eq(ch_pref_save(1, 'Bad Key!', 1), 'Geçersiz ayar adı.', 'key is checked');
eq(ch_pref_save(1, 'big', str_repeat('x', 20000)), 'Ayar çok büyük.', 'size is capped');
eq(ch_pref_save(1, 'fleet.overview', null) . json_encode(ch_prefs_of(1)), '[]', 'null resets to the default');

echo "Data transfer\n";
setting_set('ch_sof_letterhead', 'x');
$moved = array_column(rows('SELECT key FROM settings WHERE ' . ch_transfer_settings_where()), 'key');
eq(array_values(array_filter($moved, fn($k) => str_starts_with($k, 'uipref:'))), [], 'layouts are not part of Data transfer');
eq(in_array('ch_sof_letterhead', $moved, true), true, 'desk settings still are');

echo "Deleting a user\n";
ch_prefs_delete_user(2);
eq(ch_prefs_of(2), [], 'user 2’s preferences go with the user');
eq(array_keys(ch_prefs_of(12)), ['fleet.overview'], 'user 12 untouched');

echo "\n{$pass} passed, {$fail} failed\n";
exit($fail ? 1 : 0);
