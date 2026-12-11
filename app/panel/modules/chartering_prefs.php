<?php

declare(strict_types=1);

/**
 * CHARTERING · per-user screen preferences (layout of the Fleet sections, which summary boxes are open …).
 *
 * Each user keeps their own: stored in `settings` as "uipref:<user id>:<key>" → JSON. The key does not start with
 * "ch_", so Data transfer neither copies nor wipes them (user ids differ between installations, and someone's layout
 * is not data). No migration: the settings table exists on every installation. Deleting a user deletes theirs.
 */

const CH_PREF_MAX_BYTES = 16000;

function module_routes_chartering_prefs(): void
{
    route('GET', '/api/chartering/prefs', 'ch_prefs_get', '*');
    route('PUT', '/api/chartering/prefs/{key}', 'ch_prefs_put', '*');
}

function ch_pref_prefix(int $userId): string
{
    return "uipref:{$userId}:";
}

/** @return array<string, mixed> all preferences of one user: { key: value } */
function ch_prefs_of(int $userId): array
{
    $prefix = ch_pref_prefix($userId);
    $out = [];
    foreach (rows('SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?', [strlen($prefix), $prefix]) as $r) {
        $out[substr((string) $r['key'], strlen($prefix))] = json_decode((string) $r['value'], true);
    }

    return $out;
}

/** Saves one preference of one user; null deletes it (back to the default). Returns an error text or null. */
function ch_pref_save(int $userId, string $key, mixed $value): ?string
{
    if (!preg_match('/^[a-z0-9][a-z0-9_.-]{0,59}$/', $key)) {
        return 'Geçersiz ayar adı.';
    }
    $full = ch_pref_prefix($userId) . $key;
    if ($value === null) {
        q('DELETE FROM settings WHERE key = ?', [$full]);

        return null;
    }
    $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false || strlen($json) > CH_PREF_MAX_BYTES) {
        return 'Ayar çok büyük.';
    }
    setting_set($full, $json);

    return null;
}

function ch_prefs_get(array $p, array $in, array $user): never
{
    json_response((object) ch_prefs_of((int) $user['id']));
}

/** PUT { value } — value null deletes it */
function ch_prefs_put(array $p, array $in, array $user): never
{
    $value = $in['value'] ?? null;
    $err = ch_pref_save((int) $user['id'], (string) $p['key'], $value);
    $err === null || api_error($err);
    json_response(['ok' => true, 'value' => $value]);
}

/** When a user is deleted (core/auth.php → users_delete) */
function ch_prefs_delete_user(int $userId): void
{
    $prefix = ch_pref_prefix($userId);
    q('DELETE FROM settings WHERE substr(key, 1, ?) = ?', [strlen($prefix), $prefix]);
}
