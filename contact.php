<?php
// contact.php - the Contact overlay's form posts here (JSON: name, email, message, lang, page, t, website).
// Sends the message to TO through the Brevo API (key file outside the web root); until that key is placed, falls back to WordPress's mailer, then PHP's mail().
// Replies: {"ok":true} or {"ok":false,"error":"method|origin|fields|rate|send"}.
declare(strict_types=1);
const TO = 'chat@bitz.ge';
const FROM_DOMAIN = 'bitz.ge';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
$out = function (bool $ok, string $error = '', int $code = 200): void { http_response_code($code); echo json_encode(['ok' => $ok] + ($error ? ['error' => $error] : [])); exit; };
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') $out(false, 'method', 405);
$origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';                        // same site only
if ($origin !== '' && strcasecmp((string) parse_url($origin, PHP_URL_HOST), explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]) !== 0) $out(false, 'origin', 403);
$d = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($d)) $d = $_POST;
$cut = fn(string $s, int $max): string => function_exists('mb_substr') ? mb_substr($s, 0, $max, 'UTF-8') : substr($s, 0, $max);
$line = fn(string $k, int $max): string => trim($cut(preg_replace('/[\r\n\t]+/', ' ', (string) ($d[$k] ?? '')) ?? '', $max));   // one line, header-safe
$name = str_replace(['<', '>', '"'], '', $line('name', 120));
$email = $line('email', 200);
$message = trim($cut((string) ($d['message'] ?? ''), 5000));
$lang = ($d['lang'] ?? 'en') === 'ge' ? 'ge' : 'en';
// bots: the hidden field must stay empty, and nobody writes a message in under three seconds (both answered with a quiet ok)
// every quiet drop is written to the PHP error log, so a real person caught by a filter (browser autofill fills "website") can be seen
// hp_agree is a hidden checkbox: browser autofill never ticks it (it did fill the old off-screen text field), bots that tick everything do
if (($d['website'] ?? '') !== '' || ($d['hp_note'] ?? '') !== '' || !empty($d['hp_agree'])) { error_log('bitz contact: dropped by honeypot, from ' . $line('email', 200)); $out(true); }
$t = (int) ($d['t'] ?? 0);
if ($t > 0 && (int) round(microtime(true) * 1000) - $t < 1500) { error_log('bitz contact: dropped as too fast, from ' . $line('email', 200)); $out(true); }
if ($name === '' || $message === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) $out(false, 'fields', 400);
// twenty messages per hour per address (a home or office network shares one address)
$ip = $_SERVER['REMOTE_ADDR'] ?? '0';
$ledger = sys_get_temp_dir() . '/bitz-contact-' . md5($ip);
$hits = is_file($ledger) ? array_map('intval', file($ledger, FILE_IGNORE_NEW_LINES) ?: []) : [];
$hits = array_values(array_filter($hits, fn(int $x): bool => $x > time() - 3600));
if (count($hits) >= 20) $out(false, 'rate', 429);
$hits[] = time();
@file_put_contents($ledger, implode("\n", $hits));
$subject = "bitz.ge: message from $name";
$body = "Name: $name\nEmail: $email\nLanguage: $lang\nPage: " . $line('page', 300) . "\nSource: site\nIP: $ip\n\n$message\n";
$sent = false;
// 1. Brevo transactional API. The key is a file OUTSIDE the web root (never in the repo): bitz-secrets/brevo.json
//    next to or above the web folder, {"apiKey":"..."}; or the BREVO_API_KEY environment variable.
$key = (string) (getenv('BREVO_API_KEY') ?: '');
for ($dir = dirname(__DIR__), $i = 0; $key === '' && $i < 3; $i++, $dir = dirname($dir)) {
  $f = "$dir/bitz-secrets/brevo.json";
  if (is_file($f)) { $j = json_decode((string) @file_get_contents($f), true); $key = is_array($j) ? trim((string) ($j['apiKey'] ?? '')) : ''; }
}
if ($key !== '') {
  $payload = json_encode([
    'sender' => ['name' => "$name via bitz.ge", 'email' => 'chat@' . FROM_DOMAIN],
    'to' => [['email' => TO]],
    'replyTo' => ['name' => $name, 'email' => $email],
    'subject' => $subject,
    'textContent' => $body,
    'tags' => ['site-contact'],
  ], JSON_UNESCAPED_UNICODE);
  $hdr = ['api-key: ' . $key, 'accept: application/json', 'content-type: application/json'];
  $code = 0;
  if (function_exists('curl_init')) {
    $c = curl_init('https://api.brevo.com/v3/smtp/email');
    curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload, CURLOPT_HTTPHEADER => $hdr, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12]);
    $res = curl_exec($c); $code = (int) curl_getinfo($c, CURLINFO_HTTP_CODE); curl_close($c);
  } else {
    $res = @file_get_contents('https://api.brevo.com/v3/smtp/email', false, stream_context_create(['http' => ['method' => 'POST', 'header' => implode("\r\n", $hdr), 'content' => $payload, 'timeout' => 12, 'ignore_errors' => true]]));
    if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) $code = (int) $m[1];
  }
  $sent = $code >= 200 && $code < 300;
  if (!$sent) error_log("bitz contact: brevo answered $code: " . substr((string) $res, 0, 200));   // never logs the key
}
// 2. Fallback while no key is placed: WordPress's mailer if it still lives above this folder, then PHP mail().
for ($dir = __DIR__, $i = 0; !$sent && $i < 4; $i++, $dir = dirname($dir)) {                            // WordPress above this folder?
  if (!is_file("$dir/wp-load.php")) continue;
  if (!defined('WP_USE_THEMES')) define('WP_USE_THEMES', false);
  ob_start();
  try { require_once "$dir/wp-load.php"; } catch (Throwable $e) { error_log('bitz contact: wp-load failed: ' . $e->getMessage()); }
  ob_end_clean();
  if (function_exists('wp_mail')) $sent = (bool) wp_mail(TO, $subject, $body, ["From: $name via bitz.ge <accounts@" . FROM_DOMAIN . ">", "Reply-To: $name <$email>"]);
  break;
}
if (!$sent) $sent = @mail(TO, $subject, $body, ['From' => 'bitz.ge <noreply@' . FROM_DOMAIN . '>', 'Reply-To' => "$name <$email>"]);
if (!$sent) { error_log("bitz contact: could not send a message from $email"); $out(false, 'send', 500); }
$out(true);
