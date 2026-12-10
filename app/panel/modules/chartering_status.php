<?php

declare(strict_types=1);

/**
 * CHARTERING · Vessel Status: a read-only board of our ships for other departments (crew, supply …) — which
 * charterers a vessel is with and for how long, where it is, where it goes next, which agent handles each port,
 * cargo name and the next dry dock. Everything comes from Fleet, Port calls & agents, noon reports and Position
 * Monitor; nobody types anything here.
 *
 * Commercial data never leaves the server on this route: the response is built field by field from the whitelists
 * below (no hire, CP date, commissions, PDA / FDA amounts, bank, owners, notes, hire statements, accounts).
 * Accounts that only have this page (ch_view_only) are also held to a short list of API paths (chartering_api_allowed)
 * and get the live feed without row data (live_poll), so the rest of the desk stays closed to them.
 */

/** Pages that only show data and never let the account open anything else (crew / supply accounts). */
const CH_VIEW_ONLY_PAGES = ['ch-status'];

/** API paths a view-only account may call: its board, its session, the live ping and (empty for it) cell notes. */
const CH_VIEW_ONLY_API = '#^/api/(chartering/status$|oturum/|live$|notlar$)#';

/** Entities whose changes refresh the board (the live feed sends a view-only account only these, without the row). */
const CH_STATUS_ENTITIES = ['ch_fleet', 'ch_fleet_addendum', 'ch_fleet_voyage', 'ch_port_call', 'ch_noon_report', 'ch_watch', 'ch_watch_event'];

/** Fleet fields shown on the board. */
const CH_STATUS_FLEET = ['id', 'vessel', 'ex_name', 'imo', 'flag', 'vessel_type', 'teu', 'dwt', 'status', 'charterers', 'delivery_date', 'delivery_place',
    'period', 'redel_min', 'redel_max', 'redel_place', 'next_dd', 'sort'];

/** Port call fields shown on the board (agent contact details yes; PDA / FDA, checklist, notes, contact log no). */
const CH_STATUS_CALL = ['id', 'port', 'country', 'purpose', 'status', 'eta', 'etb', 'etd', 'ata', 'atd', 'cargo',
    'agent_role', 'agent_company', 'agent_person', 'agent_email', 'agent_ops_email', 'agent_phone', 'agent_mobile'];

/** Is this account limited to view-only pages? (never the administrator, never "all pages") */
function ch_view_only(array $user): bool
{
    if ($user['role'] === 'yonetici' || !is_array($user['pages']) || !$user['pages']) {
        return false;
    }
    foreach ($user['pages'] as $page) {
        if (!in_array($page, CH_VIEW_ONLY_PAGES, true)) {
            return false;
        }
    }

    return true;
}

/** 'Aliağa' / 'ALIAGA' / 'Aliaga (Nemrut)' → same key, for matching port names to Ports' time zones. */
function ch_status_port_key(?string $s): string
{
    $s = strtr(mb_strtoupper(trim((string) $s)), ['İ' => 'I', 'I' => 'I', 'Ş' => 'S', 'Ğ' => 'G', 'Ü' => 'U', 'Ö' => 'O', 'Ç' => 'C', 'Â' => 'A', 'Î' => 'I', 'Û' => 'U']);
    $s = preg_replace('/\s*\(.*$/u', '', $s);

    return (string) preg_replace('/[^A-Z0-9]/', '', $s);
}

/** 'YYYY-MM-DD HH:MM[:SS]' / ISO → unix time (read as UTC), or null. */
function ch_status_utc(?string $s): ?int
{
    if (!$s) {
        return null;
    }
    $t = strtotime(str_replace('T', ' ', rtrim($s, 'Z')) . ' UTC');

    return $t === false ? null : $t;
}

function ch_status_pick(array $row, array $keys): array
{
    return array_intersect_key($row, array_flip($keys));
}

/** The board: one entry per Fleet vessel. */
function ch_status_board(): array
{
    $fleet = rows('SELECT * FROM ch_fleet ORDER BY sort, vessel');
    if (!$fleet) {
        return [];
    }

    $tz = [];
    foreach (rows("SELECT name, tz FROM ch_ports WHERE tz IS NOT NULL AND tz <> ''") as $p) {
        $tz[ch_status_port_key($p['name'])] ??= $p['tz'];
    }

    $calls = [];
    foreach (rows('SELECT * FROM ch_port_calls WHERE ' . CH_PORT_CALL_ACTIVE . ' ORDER BY COALESCE(ata, eta, etb, etd, created_at), id') as $c) {
        $calls[(int) $c['fleet_id']][] = ch_status_pick($c, CH_STATUS_CALL) + ['tz' => $tz[ch_status_port_key($c['port'])] ?? null];
    }

    // Latest noon / position report per vessel
    $noon = [];
    foreach (rows('SELECT n.fleet_id, n.kind, n.at_utc, n.lat, n.lon, n.speed, n.next_port, n.eta, n.condition FROM ch_noon_reports n
        WHERE n.id = (SELECT m.id FROM ch_noon_reports m WHERE m.fleet_id = n.fleet_id ORDER BY m.at_utc DESC, m.id DESC LIMIT 1)') as $n) {
        $noon[(int) $n['fleet_id']] = $n;
    }

    // Last voyage line (ports and cargo name only — never the quantity)
    $voy = [];
    foreach (rows('SELECT v.fleet_id, v.load_port, v.disch_port, v.cargo, v.load_dep, v.disch_arr FROM ch_fleet_voyages v
        WHERE v.id = (SELECT w.id FROM ch_fleet_voyages w WHERE w.fleet_id = v.fleet_id AND w.load_port IS NOT NULL ORDER BY w.voy_year DESC, w.sort DESC, w.id DESC LIMIT 1)') as $v) {
        $voy[(int) $v['fleet_id']] = $v;
    }

    // Position Monitor: the same ship on the watchlist (IMO, name or ex name) — AIS or manual position, latest events
    $watch = rows('SELECT id, name, imo, last_lat, last_lon, last_sog, last_nav, last_time, last_source, last_note, ais_dest, ais_eta FROM ch_watchlist');
    $events = [];
    foreach (rows('SELECT watch_id, code, port, at, tz FROM ch_watch_events ORDER BY at DESC, id DESC') as $e) {
        if (count($events[(int) $e['watch_id']] ?? []) < 3) {
            $events[(int) $e['watch_id']][] = ['code' => $e['code'], 'port' => $e['port'], 'at' => $e['at'], 'tz' => $e['tz']];
        }
    }

    $out = [];
    foreach ($fleet as $f) {
        $id = (int) $f['id'];
        $names = array_filter([mb_strtoupper((string) $f['vessel']), mb_strtoupper((string) $f['ex_name'])]);
        $w = null;
        foreach ($watch as $x) {
            if (($f['imo'] && $x['imo'] && trim((string) $x['imo']) === trim((string) $f['imo'])) || in_array(mb_strtoupper((string) $x['name']), $names, true)) {
                $w = $x;
                break;
            }
        }

        // Position: the newer of the noon report and the watchlist position
        $pos = null;
        $n = $noon[$id] ?? null;
        if ($n && $n['lat'] !== null && $n['lon'] !== null) {
            $pos = ['lat' => (float) $n['lat'], 'lon' => (float) $n['lon'], 'at' => $n['at_utc'], 'speed' => $n['speed'] === null ? null : (float) $n['speed'],
                'source' => 'report', 'kind' => $n['kind'], 'note' => null];
        }
        if ($w && $w['last_lat'] !== null && $w['last_lon'] !== null && (!$pos || (ch_status_utc($w['last_time']) ?? 0) > (ch_status_utc($pos['at']) ?? 0))) {
            $pos = ['lat' => (float) $w['last_lat'], 'lon' => (float) $w['last_lon'], 'at' => $w['last_time'] ? substr(str_replace('T', ' ', (string) $w['last_time']), 0, 16) : null,
                'speed' => $w['last_sog'] === null ? null : (float) $w['last_sog'], 'source' => $w['last_source'] === 'manual' ? 'manual' : 'ais', 'kind' => null,
                'note' => $w['last_source'] === 'manual' ? $w['last_note'] : null];
        }

        $vc = $calls[$id] ?? [];
        $cargo = null;
        foreach ($vc as $c) {
            if ($c['status'] !== 'sailed' && $c['cargo']) {
                $cargo = $c['cargo'];
                break;
            }
        }
        $v = $voy[$id] ?? null;

        $out[] = ch_status_pick($f, CH_STATUS_FLEET) + [
            'cargo'       => $cargo ?? ($v['cargo'] ?? null),
            'position'    => $pos,
            'report_next' => $n && $n['next_port'] ? ['port' => $n['next_port'], 'eta' => $n['eta'], 'at' => $n['at_utc'], 'condition' => $n['condition']] : null,
            'ais_dest'    => $w && $w['ais_dest'] ? ['dest' => $w['ais_dest'], 'eta' => $w['ais_eta']] : null,
            'events'      => $w ? ($events[(int) $w['id']] ?? []) : [],
            'last_voyage' => $v ? ['load_port' => $v['load_port'], 'disch_port' => $v['disch_port'], 'load_dep' => $v['load_dep'], 'disch_arr' => $v['disch_arr']] : null,
            'calls'       => $vc,
        ];
    }

    return $out;
}

function module_routes_chartering_status(): void
{
    route('GET', '/api/chartering/status', fn() => json_response(['vessels' => ch_status_board(), 'at' => date('Y-m-d H:i')]), 'ch-status');
}
