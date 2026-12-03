<?php
/* =========================================================================
   order.php — приймає замовлення з сайту (кошик і «в один клік»)
   і передає в CRM. Якщо CRM недоступна — заявка не губиться:
   пишеться в orders-backup.log і йде в Telegram.
   ========================================================================= */

/* ----- НАЛАШТУВАННЯ ----- */
/* Ключі CRM і Telegram — у config.php поруч: його створює CRM під час публікації
   (розділ «Сайт» → Налаштування). Вручну тут нічого міняти не треба. */
$CRM_URL  = 'https://crm.viollini.store/api/site/order';
$CRM_KEY  = '';
$TG_TOKEN = '';
$TG_CHAT  = '';
if (is_file(__DIR__ . '/config.php')) require __DIR__ . '/config.php';
/* ========================================================================= */

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function out($code, $data) { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_UNICODE); exit; }

if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['ok' => false, 'error' => 'POST only']);

$raw = file_get_contents('php://input', false, null, 0, 20000);
$in = json_decode($raw, true);
if (!is_array($in)) out(400, ['ok' => false, 'error' => 'bad json']);

// Бот заповнив приховане поле — відповідаємо «ок», але нікуди не шлемо
if (!empty($in['website'])) out(200, ['ok' => true]);

// Не більше 5 замовлень з однієї IP за 10 хвилин
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$rl = __DIR__ . '/.ratelimit-' . md5($ip);
$hits = array_filter(array_map('intval', @file($rl, FILE_IGNORE_NEW_LINES) ?: []), function ($t) { return $t > time() - 600; });
if (count($hits) >= 5) out(429, ['ok' => false, 'error' => 'too many']);
$hits[] = time();
@file_put_contents($rl, implode("\n", $hits));

$cut = function ($v, $n) { return mb_substr(trim((string)($v ?? '')), 0, $n); };
$name  = $cut($in['name'] ?? '', 100);
$phone = preg_replace('/[^\d+]/', '', (string)($in['phone'] ?? ''));
if ($name === '' || !preg_match('/^\+380\d{9}$/', $phone)) out(400, ['ok' => false, 'error' => 'name/phone']);

$items = [];
foreach (array_slice((array)($in['items'] ?? []), 0, 30) as $it) {
    if (!is_array($it)) continue;
    $items[] = [
        'article' => $cut($it['article'] ?? '', 50),
        'name'    => $cut($it['name'] ?? '', 200),
        'color'   => $cut($it['color'] ?? '', 50),
        'size'    => $cut($it['size'] ?? '', 20),
        'price'   => max(0, (float)($it['price'] ?? 0)),
        'qty'     => max(1, min(20, (int)($it['qty'] ?? 1))),
    ];
}
if (!$items) out(400, ['ok' => false, 'error' => 'no items']);

$order = [
    'key'       => $CRM_KEY,
    'name'      => $name,
    'phone'     => $phone,
    'city'      => $cut($in['city'] ?? '', 100),
    'warehouse' => $cut($in['warehouse'] ?? '', 200),
    'city_ref'      => preg_match('/^[\w-]{36}$/', (string)($in['city_ref'] ?? '')) ? $in['city_ref'] : '',
    'warehouse_ref' => preg_match('/^[\w-]{36}$/', (string)($in['warehouse_ref'] ?? '')) ? $in['warehouse_ref'] : '',
    'comment'   => $cut($in['comment'] ?? '', 500),
    'quick'     => !empty($in['quick']),
    'lang'      => ($in['lang'] ?? '') === 'ru' ? 'ru' : 'uk',
    'page'      => $cut($in['page'] ?? '', 500),
    'items'     => $items,
    'ip'        => $ip,
    'ua'        => $cut($_SERVER['HTTP_USER_AGENT'] ?? '', 300),
    'fbp'       => $cut($_COOKIE['_fbp'] ?? '', 200),
    'fbc'       => $cut($_COOKIE['_fbc'] ?? '', 300),
];

// --- 1. CRM ---
$crmOk = false; $crmId = null;
if ($CRM_URL && $CRM_KEY) {
    $ch = curl_init($CRM_URL);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($order, JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 12,
    ]);
    $resp = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $j = json_decode((string)$resp, true);
    $crmOk = $code === 200 && !empty($j['success']);
    $crmId = $j['id'] ?? null;
}

// --- 2. Резерв: файл + Telegram, якщо CRM не прийняла ---
if (!$crmOk) {
    unset($order['key']);
    @file_put_contents(__DIR__ . '/orders-backup.log', date('c') . ' ' . json_encode($order, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX);
    if ($TG_TOKEN && $TG_CHAT) {
        $lines = array_map(function ($it) { return "• {$it['name']} №{$it['article']}, {$it['color']}, {$it['size']} × {$it['qty']} — {$it['price']} грн"; }, $items);
        $text = "⚠️ Замовлення з сайту (CRM не прийняла)\n{$name}, {$phone}\n{$order['city']}, {$order['warehouse']}\n" . implode("\n", $lines) . ($order['comment'] ? "\n💬 {$order['comment']}" : '');
        $ch = curl_init("https://api.telegram.org/bot{$TG_TOKEN}/sendMessage");
        curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => ['chat_id' => $TG_CHAT, 'text' => $text], CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8]);
        curl_exec($ch);
        curl_close($ch);
    }
}

// Покупцю завжди «прийнято»: заявка збережена або в CRM, або в резерві
out(200, ['ok' => true, 'id' => $crmId]);
