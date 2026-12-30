<?php

namespace App\Http\Controllers;

use App\Models\User;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

class SocialAuthController extends Controller
{
    public function providers()
    {
        return response()->json([
            'google' => $this->configured('google'),
            'facebook' => $this->configured('facebook'),
        ])->header('Cache-Control', 'no-store');
    }

    public function redirect(Request $request, string $provider)
    {
        abort_unless(in_array($provider, ['google', 'facebook'], true), 404);
        if (!$this->configured($provider)) {
            return $this->failure('unavailable');
        }

        $state = Str::random(64);
        $nonce = Str::random(64);
        $verifier = Str::random(96);
        $request->session()->put('social_auth.'.$provider, [
            'state' => $state,
            'nonce' => $nonce,
            'verifier' => $verifier,
            'created_at' => time(),
        ]);

        $params = [
            'client_id' => config('services.'.$provider.'.client_id'),
            'redirect_uri' => $this->callbackUrl($provider),
            'response_type' => 'code',
            'state' => $state,
            'scope' => $provider === 'google' ? 'openid email profile' : 'public_profile,email',
        ];
        if ($provider === 'google') {
            $params += [
                'nonce' => $nonce,
                'prompt' => 'select_account',
                'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
                'code_challenge_method' => 'S256',
            ];
        }

        $endpoint = $provider === 'google'
            ? 'https://accounts.google.com/o/oauth2/v2/auth'
            : 'https://www.facebook.com/'.$this->facebookVersion().'/dialog/oauth';

        return redirect()->away($endpoint.'?'.http_build_query($params, '', '&', PHP_QUERY_RFC3986));
    }

    public function callback(Request $request, string $provider)
    {
        if ($provider === 'google' && is_string($request->query('state')) && str_starts_with($request->query('state'), 'knowledge-')) {
            return app(CloudFilesController::class)->callback($request, $provider);
        }
        abort_unless(in_array($provider, ['google', 'facebook'], true), 404);
        // Consume state before any network request; a callback cannot be replayed.
        $attempt = $request->session()->pull('social_auth.'.$provider);
        $state = $request->query('state');
        if (!is_array($attempt) || !is_string($state) ||
            !hash_equals($attempt['state'], $state) || time() - $attempt['created_at'] > 600) {
            return $this->failure('expired');
        }
        if ($request->query('error')) {
            return $this->failure('cancelled');
        }
        $code = $request->query('code');
        if (!$this->configured($provider) || !is_string($code) || $code === '' || strlen($code) > 4096) {
            return $this->failure('failed');
        }

        try {
            $profile = $provider === 'google'
                ? $this->googleProfile($code, $attempt)
                : $this->facebookProfile($code);

            $user = DB::transaction(function () use ($provider, $profile) {
                $account = DB::table('social_accounts')
                    ->where('provider', $provider)->where('provider_user_id', $profile['id'])->lockForUpdate()->first();
                if ($account) {
                    $linkedUser = User::find($account->user_id);
                    if ($linkedUser) {
                        // An empty string is an explicit opt-out. An uploaded photo also takes precedence.
                        if (!empty($profile['avatar_url']) && \Illuminate\Support\Facades\Schema::hasColumn('users', 'avatar_url')) {
                            User::whereKey($linkedUser->id)->where(fn ($query) => $query->whereNull('avatar_url')->orWhere('avatar_url', 'like', 'https://%'))
                                ->update(['avatar_url' => $profile['avatar_url']]);
                        }
                        return $linkedUser;
                    }
                    // A restored database or removed user can leave an orphaned
                    // provider link. Recover through the normal creation checks.
                }

                // An email match alone must never grant access to an existing workspace.
                if (User::whereRaw('LOWER(email) = ?', [strtolower($profile['email'])])->exists()) {
                    return null;
                }

                $user = User::create([
                    'first_name' => Str::limit($profile['first_name'] ?: 'TaskOrbit', 255, ''),
                    'last_name' => Str::limit($profile['last_name'], 255, ''),
                    'email' => strtolower($profile['email']),
                    'phone_number' => null,
                    'password' => Hash::make(Str::random(64)),
                ]);
                if (!empty($profile['avatar_url']) && \Illuminate\Support\Facades\Schema::hasColumn('users', 'avatar_url')) $user->update(['avatar_url' => $profile['avatar_url']]);
                if ($account) {
                    DB::table('social_accounts')->where('id', $account->id)->update([
                        'user_id' => $user->id,
                        'updated_at' => now(),
                    ]);
                } else {
                    DB::table('social_accounts')->insert([
                        'user_id' => $user->id,
                        'provider' => $provider,
                        'provider_user_id' => $profile['id'],
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }

                return $user;
            });

            if (!$user) {
                return $this->failure('existing_account');
            }

            \Illuminate\Support\Facades\Auth::login($user);
            $request->session()->regenerate();

            // The app verifies this server session and displays the same welcome screen as password login.
            return redirect('/')->header('Cache-Control', 'no-store, private');
        } catch (Throwable $exception) {
            // Provider exceptions can contain access tokens, codes and client secrets.
            Log::warning('Social sign-in failed.', ['provider' => $provider, 'exception' => get_class($exception)]);

            return $this->failure($exception instanceof RuntimeException && $exception->getMessage() === 'email_required' ? 'email_required' : 'failed');
        }
    }

    private function googleProfile(string $code, array $attempt): array
    {
        $token = Http::asForm()->acceptJson()->timeout(15)->post('https://oauth2.googleapis.com/token', [
            'code' => $code,
            'client_id' => config('services.google.client_id'),
            'client_secret' => config('services.google.client_secret'),
            'redirect_uri' => $this->callbackUrl('google'),
            'grant_type' => 'authorization_code',
            'code_verifier' => $attempt['verifier'],
        ])->throw()->json('id_token');
        if (!is_string($token)) {
            throw new RuntimeException('Missing identity token.');
        }

        $keys = Cache::remember('social_auth.google_jwks', 3600, fn () =>
            Http::acceptJson()->timeout(15)->get('https://www.googleapis.com/oauth2/v3/certs')->throw()->json()
        );
        // Provider and application clocks can differ by a few seconds. Bound the
        // allowance to this decode, including expiry checks, without changing
        // JWT validation elsewhere in the application or long-running workers.
        $previousLeeway = JWT::$leeway;
        JWT::$leeway = 30;
        try {
            $claims = (array) JWT::decode($token, JWK::parseKeySet($keys, 'RS256'));
        } finally {
            JWT::$leeway = $previousLeeway;
        }
        if (!in_array($claims['iss'] ?? null, ['https://accounts.google.com', 'accounts.google.com'], true) ||
            ($claims['aud'] ?? null) !== config('services.google.client_id') ||
            (isset($claims['azp']) && $claims['azp'] !== config('services.google.client_id')) ||
            !hash_equals($attempt['nonce'], (string) ($claims['nonce'] ?? '')) ||
            ($claims['email_verified'] ?? false) !== true || !isset($claims['exp'])) {
            throw new RuntimeException('Invalid Google identity.');
        }

        return $this->profile($claims['sub'] ?? null, $claims['email'] ?? null,
            $claims['given_name'] ?? '', $claims['family_name'] ?? '', $claims['picture'] ?? null);
    }

    private function facebookProfile(string $code): array
    {
        $base = 'https://graph.facebook.com/'.$this->facebookVersion();
        $clientId = config('services.facebook.client_id');
        $secret = config('services.facebook.client_secret');
        $token = Http::asForm()->acceptJson()->timeout(15)->post($base.'/oauth/access_token', [
            'client_id' => $clientId,
            'client_secret' => $secret,
            'redirect_uri' => $this->callbackUrl('facebook'),
            'code' => $code,
        ])->throw()->json('access_token');
        if (!is_string($token) || $token === '') {
            throw new RuntimeException('Missing access token.');
        }

        $identity = Http::withToken($clientId.'|'.$secret)->acceptJson()->timeout(15)
            ->get($base.'/debug_token', ['input_token' => $token])->throw()->json('data');
        if (!is_array($identity) || ($identity['is_valid'] ?? false) !== true ||
            (string) ($identity['app_id'] ?? '') !== (string) $clientId ||
            empty($identity['user_id']) || ($identity['expires_at'] ?? 0) <= time()) {
            throw new RuntimeException('Invalid Facebook identity.');
        }

        $profile = Http::withToken($token)->acceptJson()->timeout(15)->get($base.'/me', [
            'fields' => 'id,email,first_name,last_name,picture.type(small)',
            'appsecret_proof' => hash_hmac('sha256', $token, $secret),
        ])->throw()->json();
        if ((string) ($profile['id'] ?? '') !== (string) $identity['user_id']) {
            throw new RuntimeException('Facebook identity mismatch.');
        }

        return $this->profile($profile['id'] ?? null, $profile['email'] ?? null,
            $profile['first_name'] ?? '', $profile['last_name'] ?? '', $profile['picture']['data']['url'] ?? null);
    }

    private function profile($id, $email, $firstName, $lastName, $picture = null): array
    {
        if (!is_string($email) || strlen($email) > 255 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new RuntimeException('email_required');
        }
        if (!is_string($id) || $id === '' || strlen($id) > 191) {
            throw new RuntimeException('Invalid provider identity.');
        }

        $avatar = is_string($picture) && strlen($picture) <= 512 && filter_var($picture, FILTER_VALIDATE_URL) && str_starts_with($picture, 'https://') ? $picture : null;
        return ['id' => $id, 'email' => $email, 'first_name' => (string) $firstName, 'last_name' => (string) $lastName, 'avatar_url' => $avatar];
    }

    private function configured(string $provider): bool
    {
        return filled(config('services.'.$provider.'.client_id')) && filled(config('services.'.$provider.'.client_secret'));
    }

    private function callbackUrl(string $provider): string
    {
        return config('services.'.$provider.'.redirect') ?: rtrim(config('app.url'), '/').'/auth/social/'.$provider.'/callback';
    }

    private function facebookVersion(): string
    {
        $version = config('services.facebook.version');

        return is_string($version) && preg_match('/^v\d+\.\d+$/', $version) ? $version : 'v27.0';
    }

    private function failure(string $reason)
    {
        return redirect('/auth/login?social_error='.$reason)->header('Cache-Control', 'no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }
}
