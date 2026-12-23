<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <title>Signing in · TaskOrbit</title>
    <style nonce="{{ $nonce }}">
        body { display: grid; place-items: center; min-height: 100dvh; margin: 0; background: #171d35; color: #f5f7ff; font: 16px/1.6 system-ui, sans-serif; }
        main { max-width: 420px; padding: 32px; text-align: center; } .mark { position:relative;display:grid;place-items:center;width:80px;height:80px;margin:0 auto 28px;border:1px solid #5e98bb;border-radius:23px;background:#213453;box-shadow:0 18px 60px #3273a444;animation:appear .5s ease both } .mark:before { content:"";position:absolute;inset:-11px;border:1px solid #72bde7;border-radius:32px;animation:pulse 2s ease-in-out infinite } .bar { height:4px;max-width:180px;margin:26px auto 0;overflow:hidden;border-radius:9px;background:#30475e } .bar:before { content:"";display:block;width:36%;height:100%;background:#79cbf5;animation:slide 1.4s ease-in-out infinite } @keyframes pulse { 50% { transform:scale(1.1);opacity:.15 } } @keyframes slide { to { transform:translateX(290%) } } @keyframes appear { from { opacity:0;transform:translateY(9px) } to { opacity:1;transform:translateY(0) } } @media (prefers-reduced-motion: reduce) { .mark,.mark:before,.bar:before { animation:none } }
        h1 { font-size: 26px; letter-spacing: -.04em; }
        p { color: #c6cee5; }
    </style>
</head>
<body>
    <main>
        <div class="mark"><img src="{{ rtrim(config('app.frontend_base_url', config('app.url')), '/') }}{{ config('app.public_asset_prefix') }}/icons/taskorbit-48.png" width="48" height="48" alt=""></div>
        <h1>Welcome to TaskOrbit</h1>
        <p id="status" role="status">Bringing your work together…</p><div class="bar" aria-hidden="true"></div>
        <noscript>Enable JavaScript to finish signing in.</noscript>
    </main>
    <script nonce="{{ $nonce }}">
        // Remove the one-time authorization code from browser history immediately.
        history.replaceState(null, '', '/auth/login');
        try {
            const user = {{ Illuminate\Support\Js::from($userData) }};
            Object.entries(user).forEach(([key, value]) => localStorage.setItem(key, value));
            setTimeout(() => location.replace('/'), 450);
        } catch (_) {
            document.getElementById('status').textContent = 'Allow browser storage, then try signing in again.';
        }
    </script>
</body>
</html>
