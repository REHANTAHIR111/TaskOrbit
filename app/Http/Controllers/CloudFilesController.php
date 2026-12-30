<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class CloudFilesController extends Controller
{
    private const PROVIDERS = [
        'google' => ['https://accounts.google.com/o/oauth2/v2/auth', 'https://oauth2.googleapis.com/token', 'https://www.googleapis.com/auth/drive.metadata.readonly'],
        'microsoft' => ['https://login.microsoftonline.com/common/oauth2/v2.0/authorize', 'https://login.microsoftonline.com/common/oauth2/v2.0/token', 'Files.Read'],
        'box' => ['https://account.box.com/api/oauth2/authorize', 'https://api.box.com/oauth2/token', null],
        'dropbox' => ['https://www.dropbox.com/oauth2/authorize', 'https://api.dropboxapi.com/oauth2/token', 'sharing.read'],
    ];

    private function finish(array $files = [], ?string $error = null)
    {
        return response()->view('cloud-files', compact('files', 'error'))
            ->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }

    public function connect(Request $request, string $provider)
    {
        if (!$request->user()) return $this->finish([], 'Sign in to TaskOrbit again.');
        $id = config("services.$provider.client_id");
        if (!$id || !config("services.$provider.client_secret")) {
            return $this->finish([], 'Ask your TaskOrbit administrator to configure this provider’s OAuth client ID and secret.');
        }
        $state = 'knowledge-'.Str::random(60);
        $base = rtrim(config('app.url'), '/');
        $redirect = $provider === 'google' ? (config('services.google.redirect') ?: $base.'/auth/social/google/callback') : $base.'/knowledge/callback/'.$provider;
        $attempts = array_filter($request->session()->get('knowledge.attempts', []), fn ($attempt) => $attempt['expires'] >= time());
        $attempts[$state] = [
            'state' => $state, 'user' => $request->user()->id, 'provider' => $provider,
            'redirect' => $redirect, 'expires' => time() + 600,
        ];
        $request->session()->put('knowledge.attempts', array_slice($attempts, -8, null, true));
        [$url, , $scope] = self::PROVIDERS[$provider];
        return redirect()->away($url.'?'.http_build_query([
            'client_id' => $id, 'redirect_uri' => $redirect, 'state' => $state, 'response_type' => 'code', 'scope' => $scope,
        ]));
    }

    public function callback(Request $request, string $provider)
    {
        $state = $request->query('state');
        $attempt = is_string($state) && preg_match('/^knowledge-[A-Za-z0-9]{60}$/D', $state)
            ? $request->session()->pull('knowledge.attempts.'.$state) : null;
        if (!$attempt || $attempt['user'] !== $request->user()?->id || $attempt['provider'] !== $provider ||
            $attempt['expires'] < time() || !hash_equals($attempt['state'], $state) ||
            !is_string($request->query('code'))) {
            return $this->finish([], 'Access was cancelled or expired. Connect again to choose a file.');
        }
        try {
            $token = Http::asForm()->timeout(15)->post(self::PROVIDERS[$provider][1], [
                'grant_type' => 'authorization_code', 'code' => $request->query('code'), 'redirect_uri' => $attempt['redirect'],
                'client_id' => config("services.$provider.client_id"), 'client_secret' => config("services.$provider.client_secret"),
            ])->throw()->json('access_token');
            if (!$token) return $this->finish([], 'Unable to authorize access.');
            $client = Http::withToken($token)->timeout(15);
            $items = match ($provider) {
                'google' => $client->get('https://www.googleapis.com/drive/v3/files', [
                    'q' => "trashed=false and mimeType!='application/vnd.google-apps.folder'",
                    'orderBy' => 'modifiedTime desc', 'fields' => 'files(name,webViewLink)', 'pageSize' => 100,
                ])->throw()->json('files'),
                'microsoft' => $client->get('https://graph.microsoft.com/v1.0/me/drive/root/children', [
                    '$select' => 'name,webUrl,file', '$top' => 100,
                ])->throw()->json('value'),
                'box' => $client->get('https://api.box.com/2.0/folders/0/items', ['limit' => 100])->throw()->json('entries'),
                'dropbox' => $client->withBody('{}', 'application/json')->post('https://api.dropboxapi.com/2/sharing/list_shared_links')->throw()->json('links'),
            };
            $files = [];
            foreach ($items as $item) {
                if ($provider === 'microsoft' && !isset($item['file'])) continue;
                if ($provider === 'box' && $item['type'] !== 'file') continue;
                $url = $provider === 'box' ? 'https://app.box.com/file/'.$item['id'] : ($item['webViewLink'] ?? $item['webUrl'] ?? $item['url'] ?? '');
                if (str_starts_with($url, 'https://')) $files[] = ['title' => $item['name'], 'url' => $url];
            }
            return $this->finish($files);
        } catch (\Illuminate\Http\Client\HttpClientException $exception) {
            return $this->finish([], 'Could not load files. Check provider access and try again.');
        }
    }
}
