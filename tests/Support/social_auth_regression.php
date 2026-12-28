<?php

// No provider calls or persistent database writes. Run: php tests/Support/social_auth_regression.php
require __DIR__.'/../../vendor/autoload.php';

use App\Http\Controllers\SocialAuthController;
use App\Models\User;
use Firebase\JWT\JWT;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $exception): void {
    fwrite(STDERR, $exception->getMessage()."\n");
    exit(1);
});
config([
    'database.default' => 'sqlite',
    'database.connections.sqlite.database' => ':memory:',
    'cache.default' => 'array',
    'logging.default' => 'null',
    'logging.channels.null' => ['driver' => 'monolog', 'handler' => Monolog\Handler\NullHandler::class],
    'app.url' => 'https://taskorbit.test',
    'services.google' => ['client_id' => 'google-client', 'client_secret' => 'google-secret', 'redirect' => null],
    'services.facebook' => ['client_id' => 'facebook-client', 'client_secret' => 'facebook-secret', 'redirect' => null, 'version' => 'v27.0'],
]);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') {
    throw new RuntimeException('Refusing to run outside an in-memory database.');
}
(require __DIR__.'/../../database/migrations/2014_10_12_000000_create_users_table.php')->up();
(require __DIR__.'/../../database/migrations/2026_11_30_000001_create_social_accounts_table.php')->up();
Http::preventStrayRequests();

$passed = 0;
function check(bool $condition, string $message): void
{
    global $passed;
    if (!$condition) {
        throw new RuntimeException('FAIL: '.$message);
    }
    $passed++;
}

function requestWithSession(array $query = []): Request
{
    $request = Request::create('/auth/social/google/callback', 'GET', $query);
    $session = new Store('social-test', new ArraySessionHandler(120));
    $session->start();
    $request->setLaravelSession($session);

    return $request;
}

$controller = new SocialAuthController;
$status = $controller->providers()->getData(true);
check($status === ['google' => true, 'facebook' => true], 'Availability exposes booleans only');
config(['services.google.client_secret' => '']);
check(str_contains($controller->redirect(requestWithSession(), 'google')->getTargetUrl(), 'unavailable'), 'Missing credentials fail cleanly');
config(['services.google.client_secret' => 'google-secret']);

// Match the real routes, including ordering before the SPA catch-all.
foreach (['providers' => 'providers', 'google/redirect' => 'redirect', 'facebook/callback' => 'callback'] as $path => $method) {
    $route = $app['router']->getRoutes()->match(Request::create('/auth/social/'.$path, 'GET'));
    check($route->getActionName() === SocialAuthController::class.'@'.$method, 'Social route precedes catch-all: '.$path);
}

$keyOptions = ['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA];
$windowsOpenSslConfig = dirname(PHP_BINARY).'/extras/ssl/openssl.cnf';
if (PHP_OS_FAMILY === 'Windows' && is_file($windowsOpenSslConfig)) {
    $keyOptions['config'] = $windowsOpenSslConfig;
}
$key = openssl_pkey_new($keyOptions);
if ($key === false) {
    throw new RuntimeException('OpenSSL RSA key generation is required for this test.');
}
if (!openssl_pkey_export($key, $privateKey, null, $keyOptions)) {
    throw new RuntimeException('Could not export test signing key.');
}
$details = openssl_pkey_get_details($key);
$base64url = fn (string $bytes) => rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
Cache::put('social_auth.google_jwks', ['keys' => [[
    'kty' => 'RSA', 'kid' => 'test-key', 'alg' => 'RS256', 'use' => 'sig',
    'n' => $base64url($details['rsa']['n']), 'e' => $base64url($details['rsa']['e']),
]]], 3600);

$claims = [];
$facebook = [];
$tokenFailure = false;
Http::fake(function ($request) use (&$claims, &$facebook, &$tokenFailure, $privateKey) {
    if (str_contains($request->url(), 'oauth2.googleapis.com/token')) {
        if ($tokenFailure) {
            return Http::response(['error' => 'invalid_grant'], 400);
        }
        return Http::response(['id_token' => JWT::encode($claims, $privateKey, 'RS256', 'test-key')]);
    }
    if (str_contains($request->url(), '/oauth/access_token')) {
        return Http::response(['access_token' => 'provider-secret-token']);
    }
    if (str_contains($request->url(), '/debug_token')) {
        return Http::response(['data' => $facebook['debug']]);
    }
    if (str_contains($request->url(), '/me?')) {
        return Http::response($facebook['profile']);
    }
    throw new RuntimeException('Unexpected HTTP request.');
});

function startAttempt(SocialAuthController $controller, string $provider): Request
{
    $request = requestWithSession();
    $controller->redirect($request, $provider);
    $attempt = $request->session()->get('social_auth.'.$provider);
    $request->query->replace(['state' => $attempt['state'], 'code' => 'one-time-code']);

    return $request;
}

function googleClaims(Request $request, array $overrides = []): array
{
    return array_replace([
        'iss' => 'https://accounts.google.com', 'aud' => 'google-client',
        'iat' => time(), 'exp' => time() + 300, 'sub' => 'google-user-1',
        'nonce' => $request->session()->get('social_auth.google.nonce'),
        'email' => 'google@example.test', 'email_verified' => true,
        'given_name' => 'Google', 'family_name' => 'User',
    ], $overrides);
}

$request = startAttempt($controller, 'google');
parse_str(parse_url($controller->redirect($request, 'google')->getTargetUrl(), PHP_URL_QUERY), $params);
check($params['redirect_uri'] === 'https://taskorbit.test/auth/social/google/callback', 'Callback derives from app URL');
check($params['code_challenge_method'] === 'S256' && strlen($params['code_challenge']) === 43, 'Google uses PKCE');
$request->query->replace(['state' => 'wrong', 'code' => 'code']);
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'expired'), 'Wrong state rejected');
check(!$request->session()->has('social_auth.google'), 'Invalid callback consumes state');

$request = startAttempt($controller, 'google');
$request->query->set('error', 'access_denied');
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'cancelled'), 'Cancellation handled');
$request = startAttempt($controller, 'google');
$request->session()->put('social_auth.google.created_at', time() - 601);
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'expired'), 'Expired state rejected');
check(str_contains($controller->callback(requestWithSession(['state' => 'x', 'code' => 'x']), 'google')->getTargetUrl(), 'expired'), 'Unsolicited callback rejected');

$request = startAttempt($controller, 'google');
$verifier = $request->session()->get('social_auth.google.verifier');
$claims = googleClaims($request);
$response = $controller->callback($request, 'google');
check($response->getStatusCode() === 302, 'Google creates a new account and redirects to the authenticated app');
check(User::count() === 1 && DB::table('social_accounts')->count() === 1, 'Account and identity saved together');
check((int) auth()->id() === (int) User::first()->id, 'Google callback authenticates the server session');
check(User::first()->phone_number === null, 'Social account does not fabricate a phone number');
check(in_array(parse_url($response->getTargetUrl(), PHP_URL_PATH), ['', '/', null], true) && !str_contains($response->getContent(), 'google-secret'), 'Server session handoff without provider secrets');
check(str_contains($response->headers->get('Cache-Control'), 'no-store'), 'Success cannot be cached');
$recorded = Http::recorded();
check($recorded->last()[0]['code_verifier'] === $verifier, 'Token exchange uses original PKCE verifier');
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'expired'), 'Success callback cannot be replayed');

$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['email' => 'changed@example.test']);
check($controller->callback($request, 'google')->getStatusCode() === 302 && User::count() === 1, 'Returning provider ID reuses original account');

$previousLeeway = JWT::$leeway;
$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['iat' => time() + 5]);
check($controller->callback($request, 'google')->getStatusCode() === 302, 'Small Google clock drift is accepted');
check(JWT::$leeway === $previousLeeway, 'JWT leeway restored after success');
$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['iat' => time() + 120]);
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'failed'), 'Large future issuance remains rejected');
check(JWT::$leeway === $previousLeeway, 'JWT leeway restored after rejection');

foreach ([['aud' => 'other-app'], ['iss' => 'https://attacker.test'], ['nonce' => 'wrong'], ['email_verified' => false], ['exp' => time() - 100], ['email' => '']] as $invalid) {
    $request = startAttempt($controller, 'google');
    $claims = googleClaims($request, $invalid);
    check($controller->callback($request, 'google')->getStatusCode() === 302, 'Google rejects invalid '.array_key_first($invalid));
}
check(User::count() === 1, 'Invalid identities create no users');
$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['sub' => 'another-google-id']);
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'existing_account'), 'Matching email never silently links a workspace');
check(User::count() === 1, 'Collision creates no duplicate user');
$request = startAttempt($controller, 'google');
$tokenFailure = true;
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'failed'), 'Provider outage returns safe error');
$tokenFailure = false;

$facebook = [
    'debug' => ['is_valid' => true, 'app_id' => 'facebook-client', 'user_id' => 'fb-user-1', 'expires_at' => time() + 300],
    'profile' => ['id' => 'fb-user-1', 'email' => 'facebook@example.test', 'first_name' => 'Facebook', 'last_name' => 'User'],
];
$request = startAttempt($controller, 'facebook');
$response = $controller->callback($request, 'facebook');
check($response->getStatusCode() === 302, 'Facebook creates a new account');
check(User::count() === 2 && DB::table('social_accounts')->count() === 2, 'Facebook identity stored');
check(!str_contains($response->getContent(), 'provider-secret-token'), 'Facebook token never reaches browser');
$request = startAttempt($controller, 'facebook');
check($controller->callback($request, 'facebook')->getStatusCode() === 302 && User::count() === 2, 'Returning Facebook user reuses account');
$facebook['debug']['app_id'] = 'wrong-app';
check(str_contains($controller->callback(startAttempt($controller, 'facebook'), 'facebook')->getTargetUrl(), 'failed'), 'Foreign Facebook token rejected');
$facebook['debug']['app_id'] = 'facebook-client';
$facebook['profile']['id'] = 'wrong-user';
check(str_contains($controller->callback(startAttempt($controller, 'facebook'), 'facebook')->getTargetUrl(), 'failed'), 'Facebook token subject mismatch rejected');
$facebook['profile']['id'] = 'fb-user-1';
unset($facebook['profile']['email']);
check(str_contains($controller->callback(startAttempt($controller, 'facebook'), 'facebook')->getTargetUrl(), 'email_required'), 'Missing Facebook email has actionable error');

// The migration also tolerates an earlier phpMyAdmin installation.
(require __DIR__.'/../../database/migrations/2026_11_30_000001_create_social_accounts_table.php')->up();
check(DB::table('social_accounts')->count() === 2, 'Repeated migration preserves identity data');
// Restored live databases can contain provider links to users that no longer exist.
$orphanId = DB::table('social_accounts')->insertGetId([
    'provider' => 'google', 'provider_user_id' => 'orphan-google-id', 'user_id' => 999999,
    'created_at' => now(), 'updated_at' => now(),
]);
$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['sub' => 'orphan-google-id', 'email' => 'recovered@example.test']);
check($controller->callback($request, 'google')->getStatusCode() === 302, 'Orphaned provider link recovers instead of ModelNotFound');
$recoveredUser = User::where('email', 'recovered@example.test')->first();
check($recoveredUser !== null, 'Recovery creates a user only for an unused email');
check(DB::table('social_accounts')->where('id', $orphanId)->value('user_id') === $recoveredUser->id, 'Recovery repairs the same identity row');
check(DB::table('social_accounts')->where('provider_user_id', 'orphan-google-id')->count() === 1, 'Recovery creates no duplicate identity');
$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['sub' => 'orphan-google-id', 'email' => 'recovered@example.test']);
check($controller->callback($request, 'google')->getStatusCode() === 302 && User::count() === 3, 'Recovered identity returns to the same account');

$collisionId = DB::table('social_accounts')->insertGetId([
    'provider' => 'google', 'provider_user_id' => 'orphan-collision-id', 'user_id' => 999998,
    'created_at' => now(), 'updated_at' => now(),
]);
$request = startAttempt($controller, 'google');
$claims = googleClaims($request, ['sub' => 'orphan-collision-id', 'email' => 'google@example.test']);
check(str_contains($controller->callback($request, 'google')->getTargetUrl(), 'existing_account'), 'Orphan recovery does not take over an existing email account');
check(DB::table('social_accounts')->where('id', $collisionId)->value('user_id') === 999998, 'Collision leaves the identity unlinked');
check(User::count() === 3, 'Collision creates no user and removes no user');

echo "PASS: {$passed} social-auth regression checks (SQLite :memory:, HTTP faked).\n";
