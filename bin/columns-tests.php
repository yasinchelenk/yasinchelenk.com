<?php

declare(strict_types=1);

// Köşe yazılarını otomatik alma testleri (ağ kullanmaz): php bin/columns-tests.php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/app/helpers.php';
require dirname(__DIR__) . '/app/site/store.php';

$fails = 0;
$check = function (string $name, bool $ok) use (&$fails): void {
    echo ($ok ? '  ok  ' : ' HATA ') . $name . "\n";
    $fails += $ok ? 0 : 1;
};

$src = 'https://www.yenihaberler.com.tr/yasin-celenk';
$art = fn(string $title, string $path, string $date, string $who = 'yasin-celenk') => [
    '@type' => 'Article', 'headline' => $title, 'url' => "https://www.yenihaberler.com.tr/{$path}",
    'datePublished' => $date, 'author' => ['@id' => "https://www.yenihaberler.com.tr/{$who}#person"],
];
$page = fn(array $parts) => '<html><script type="application/ld+json">{bozuk</script><script type="application/ld+json">'
    . json_encode(['@type' => 'ProfilePage', 'hasPart' => $parts]) . '</script></html>';

$items = columns_parse($page([
    $art('Karadeniz&#039;de Dümen Tutmak', 'karadenizde-dumen-tutmak', '2026-11-26T10:42:59+03:00'),
    $art('Denizde Yılbaşı', 'denizde-yilbasi', '2026-12-30T10:00:00+03:00'),
    $art('Başkasının yazısı', 'baska', '2026-12-31T10:00:00+03:00', 'berk-kucuk'),
    ['url' => 'https://example.com/x'] + $art('Başka site', 'x', '2026-12-31T10:00:00+03:00'),
    ['url' => 'javascript:alert(1)'] + $art('Zararlı', 'y', '2026-12-31T10:00:00+03:00'),
]), $src);
$check('yalnızca yazarın kendi yazıları, en yenisi üstte', array_column($items, 'title') === ['Denizde Yılbaşı', "Karadeniz'de Dümen Tutmak"]);
$check('boş / bozuk sayfa → boş liste', columns_parse('<html></html>', $src) === []);
$check('Türkçe tarih', columns_date('2026-12-09') === '9 Aralık 2026');

$file = site_dir('columns.json');
$backup = is_file($file) ? file_get_contents($file) : null;
@unlink($file);
if (content('media.columns_auto') && content('media.columns_url') === $src) {
    $calls = 0;
    $fetch = function () use (&$calls, $page, $art): string {
        $calls++;
        return $page([$art('Denizde Yılbaşı', 'denizde-yilbasi', '2026-12-30T10:00:00+03:00'), $art('2026: Denizin Zor Yılı', '2026-denizin-zor-yili', '2026-12-17T15:35:13+03:00')]);
    };
    columns_refresh($fetch);
    columns_refresh($fetch);
    $check('süresi dolmadan tekrar çekilmez', $calls === 1);
    $list = columns_articles();
    $check('yeni yazı en üstte', $list[0]['title'] === 'Denizde Yılbaşı' && $list[0]['meta'] === '30 Aralık 2026');
    $urls = array_column($list, 'url');
    $check('elle girilenlerle çift kayıt yok', count($urls) === count(array_unique($urls)));
    lang('en');
    $check('İngilizce çeviri korunur, yeni yazı Türkçe başlıkla', columns_articles()[1]['title'] === "2026: The Sea's Hard Year" && columns_articles()[0]['title'] === 'Denizde Yılbaşı');

    $old = ['tried_at' => time() - COLUMNS_TTL - 1, 'ok_at' => time() - COLUMNS_TTL - 1] + columns_cache();
    site_write($file, json_encode($old));
    columns_refresh(fn() => '');
    $check('kaynak kapalıyken eldeki liste kalır', count(columns_cache()['items']) === 2 && columns_cache()['ok_at'] === $old['ok_at']);
}
$backup === null ? @unlink($file) : file_put_contents($file, $backup);

echo $fails ? "{$fails} hata\n" : "Tümü geçti\n";
exit($fails ? 1 : 0);
