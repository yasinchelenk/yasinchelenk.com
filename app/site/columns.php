<?php

declare(strict_types=1);

/**
 * Köşe yazılarını yazar sayfasından (media.columns_url) kendiliğinden alır. Sayfadaki schema.org verisi
 * (JSON-LD Article kayıtları) okunur, storage/site/columns.json'da saklanır. Yenileme ana sayfa ziyaretçiye
 * gönderildikten sonra yapılır; cron gerekmez. Kaynağa ulaşılamazsa eldeki liste gösterilmeye devam eder.
 */

const COLUMNS_TTL = 6 * 3600;    // başarılı okumadan sonra bekleme
const COLUMNS_RETRY = 3600;      // başarısız denemeden sonra bekleme
const COLUMNS_SHOW = 6;          // sitede gösterilen yazı sayısı

/** @return array{source?: string, tried_at?: int, ok_at?: int, items?: list<array{title: string, date: string, url: string}>} */
function columns_cache(): array
{
    $file = site_dir('columns.json');
    $cache = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

    return is_array($cache) && ($cache['source'] ?? '') === content('media.columns_url') ? $cache : [];
}

/**
 * Sitede gösterilecek yazılar, en yenisi üstte. Site Yönetimi'nde aynı bağlantıyla kayıtlı yazının
 * başlığı ve tarihi (ör. İngilizce çevirisi) önceliklidir.
 *
 * @return list<array{title: string, meta: string, url: string}>
 */
function columns_articles(): array
{
    $key = fn(string $url) => preg_replace('#^https?://(www\.)?|/$#', '', $url);
    $manual = [];
    foreach (content('media.articles') as $i => $a) {
        $manual[$a['url'] !== '' ? $key($a['url']) : "#{$i}"] = ['title' => t($a['title']), 'meta' => t($a['date']), 'url' => $a['url']];
    }

    $out = [];
    if (content('media.columns_auto')) {
        foreach (columns_cache()['items'] ?? [] as $a) {
            $k = $key($a['url']);
            $m = $manual[$k] ?? ['title' => '', 'meta' => ''];
            $out[$k] = ['title' => $m['title'] ?: $a['title'], 'meta' => $m['meta'] ?: columns_date($a['date']), 'url' => $a['url']];
        }
    }

    return array_slice(array_values($out + $manual), 0, COLUMNS_SHOW);
}

/** "2026-12-17" → "17 Aralık 2026" / "17 December 2026" */
function columns_date(string $date): string
{
    [$y, $m, $d] = array_map('intval', explode('-', $date));
    $months = lang() === 'tr'
        ? ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
        : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    return "{$d} {$months[$m - 1]} {$y}";
}

/** Yazar sayfasının HTML'inden yazıları çıkarır. @return list<array{title: string, date: string, url: string}> */
function columns_parse(string $html, string $source): array
{
    $host = fn(string $url) => preg_replace('/^www\./', '', strtolower((string) parse_url($url, PHP_URL_HOST)));
    $items = [];
    $walk = function (mixed $node) use (&$walk, &$items, $host, $source): void {
        if (!is_array($node)) {
            return;
        }
        $url = $node['url'] ?? null;
        $title = $node['headline'] ?? null;
        $date = $node['datePublished'] ?? null;
        $author = $node['author']['@id'] ?? $source;
        if (is_string($url) && is_string($title) && is_string($date) && trim($title) !== ''
            && preg_match('#^https?://#i', $url) && $host($url) === $host($source)
            && preg_match('/^\d{4}-(0[1-9]|1[0-2])-\d{2}/', $date)
            && is_string($author) && strtok($author, '#') === $source) {
            $items[$url] = ['title' => mb_substr(trim(html_entity_decode($title, ENT_QUOTES | ENT_HTML5, 'UTF-8')), 0, 200), 'date' => substr($date, 0, 10), 'at' => $date, 'url' => $url];
        }
        array_walk($node, fn($child) => $walk($child));
    };

    preg_match_all('#<script[^>]*application/ld\+json[^>]*>(.*?)</script>#is', $html, $blocks);
    foreach ($blocks[1] as $json) {
        $walk(json_decode(trim($json), true));
    }
    usort($items, fn($a, $b) => strcmp($b['at'], $a['at']));

    return array_map(function (array $a): array {
        unset($a['at']);
        return $a;
    }, array_slice($items, 0, 20));
}

/** Süresi geldiyse listeyi yeniler. $fetch testler için değiştirilebilir. */
function columns_refresh(?callable $fetch = null): void
{
    $source = (string) content('media.columns_url');
    if (!content('media.columns_auto') || !preg_match('#^https?://#i', $source)) {
        return;
    }
    $cache = columns_cache();
    $wait = ($cache['ok_at'] ?? 0) === ($cache['tried_at'] ?? null) ? COLUMNS_TTL : COLUMNS_RETRY;
    if (time() - ($cache['tried_at'] ?? 0) < $wait) {
        return;
    }

    // Önce denemeyi yaz: aynı anda gelen ziyaretler kaynağı tekrar tekrar çağırmasın.
    $now = time();
    $cache = ['source' => $source, 'tried_at' => $now, 'ok_at' => $cache['ok_at'] ?? 0, 'items' => $cache['items'] ?? []];
    $save = fn(array $c) => site_write(site_dir('columns.json'), json_encode($c, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $save($cache);

    $items = columns_parse(($fetch ?? 'columns_fetch')($source), $source);
    if ($items) {
        $save(['ok_at' => $now, 'items' => $items] + $cache);
    }
}

function columns_fetch(string $url): string
{
    if (!function_exists('curl_init')) {
        return '';
    }
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS      => 3,
        CURLOPT_PROTOCOLS      => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_TIMEOUT        => 8,
        CURLOPT_ENCODING       => '',
        CURLOPT_USERAGENT      => 'Mozilla/5.0 (compatible; ' . site_host() . '; +' . config('site.url') . ')',
    ]);
    $body = curl_exec($ch);

    return is_string($body) && curl_getinfo($ch, CURLINFO_RESPONSE_CODE) === 200 ? $body : '';
}

/** Sayfa ziyaretçiye gönderildikten sonra yenilemeyi çalıştırır. */
function columns_refresh_later(): void
{
    register_shutdown_function(function (): void {
        session_write_close();
        if (function_exists('fastcgi_finish_request')) {
            fastcgi_finish_request();
        } elseif (function_exists('litespeed_finish_request')) {
            litespeed_finish_request();
        }
        try {
            columns_refresh();
        } catch (Throwable $e) {
            error_log('columns: ' . $e->getMessage());
        }
    });
}
