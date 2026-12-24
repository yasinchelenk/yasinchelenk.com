<?php
/** @var array $section */
/** @var bool $alt */
$media = content('media');
$blocks = [
    ['icon' => 'pen', 'title' => $media['columns_title'], 'text' => $media['columns_text'], 'url' => $media['columns_url'], 'button' => $media['columns_button'],
        'items' => columns_articles()],
    ['icon' => 'music', 'title' => $media['music_title'], 'text' => $media['music_text'], 'url' => $media['music_url'], 'button' => $media['music_button'],
        'items' => array_map(fn($m) => ['title' => $m['title'], 'meta' => t($m['detail']), 'url' => $m['url']], $media['tracks'])],
];
$blocks = array_filter($blocks, fn($b) => $b['items'] || $b['url'] !== '');
?>
<?php if ($blocks): ?>
<section class="section<?= $alt ? ' section--alt' : '' ?>" id="<?= e($section['id']) ?>"<?php if ($okAt = columns_cache()['ok_at'] ?? 0): ?> data-columns-updated="<?= date('c', $okAt) ?>"<?php endif; ?>>
    <div class="container">
        <?php render('sections/_head', ['section' => $section]) ?>
        <div class="media">
            <?php foreach ($blocks as $block): ?>
                <article class="media__block">
                    <h3><?= icon($block['icon']) ?> <?= e(t($block['title'])) ?></h3>
                    <?php if (t($block['text']) !== ''): ?><p class="muted"><?= e(t($block['text'])) ?></p><?php endif; ?>
                    <?php if ($block['items']): ?>
                        <ul class="media__list">
                            <?php foreach ($block['items'] as $item): ?>
                                <li>
                                    <?php if ($item['url'] !== ''): ?><a href="<?= e($item['url']) ?>" target="_blank" rel="noopener"><?php else: ?><div><?php endif; ?>
                                        <strong><?= e($item['title']) ?></strong>
                                        <?php if ($item['meta'] !== ''): ?><span><?= e($item['meta']) ?></span><?php endif; ?>
                                    <?= $item['url'] !== '' ? '</a>' : '</div>' ?>
                                </li>
                            <?php endforeach; ?>
                        </ul>
                    <?php endif; ?>
                    <?php if ($block['url'] !== '' && t($block['button']) !== ''): ?>
                        <a href="<?= e($block['url']) ?>" class="btn btn--primary btn--sm" target="_blank" rel="noopener"><?= e(t($block['button'])) ?> <?= icon('arrow') ?></a>
                    <?php endif; ?>
                </article>
            <?php endforeach; ?>
        </div>
    </div>
</section>
<?php endif; ?>
