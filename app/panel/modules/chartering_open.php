<?php

declare(strict_types=1);

/**
 * CHARTERING · Fleet · Open positions: where and when each vessel opens for her next employment, offered to brokers as
 * a position list ("M/V BOSTON TRADER – 37,000 DWT SDBC / 2008 – OPEN SANTOS 20-25 DEC"). Stored on ch_fleet:
 * open_port / open_from / open_to (empty = taken from the redelivery range and dates), open_specs (the spec line as the
 * desk writes it in a position list), open_note and open_hide (keep the vessel out of the list).
 * The list and the e-mail text are built in the browser (chartering/openpos.js); nothing is sent from the server.
 */

const CH_FLEET_OPEN = ['open_port' => 'TEXT', 'open_from' => 'TEXT', 'open_to' => 'TEXT', 'open_note' => 'TEXT', 'open_specs' => 'TEXT', 'open_hide' => 'INTEGER'];

function chartering_migrate_140(PDO $pdo): void
{
    $have = array_column($pdo->query('PRAGMA table_info(ch_fleet)')->fetchAll(), 'name');
    foreach (CH_FLEET_OPEN as $k => $t) {
        if (!in_array($k, $have, true)) {
            $pdo->exec("ALTER TABLE ch_fleet ADD COLUMN {$k} {$t}");
        }
    }
}
