<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <title>Signing in · TaskOrbit</title>
    <style nonce="{{ $nonce }}">
        body { display: grid; place-items: center; min-height: 100dvh; margin: 0; background: #171d35; color: #f5f7ff; font: 16px/1.6 system-ui, sans-serif; }
        main { max-width: 380px; padding: 32px; text-align: center; }
        h1 { font-size: 26px; letter-spacing: -.04em; }
        p { color: #c6cee5; }
    </style>
</head>
<body>
    <main>
        <h1>Welcome to TaskOrbit</h1>
        <p id="status" role="status">Opening your workspace…</p>
        <noscript>Enable JavaScript to finish signing in.</noscript>
    </main>
    <script nonce="{{ $nonce }}">
        // Remove the one-time authorization code from browser history immediately.
        history.replaceState(null, '', '/auth/login');
        try {
            const user = {{ Illuminate\Support\Js::from($userData) }};
            Object.entries(user).forEach(([key, value]) => localStorage.setItem(key, value));
            location.replace('/');
        } catch (_) {
            document.getElementById('status').textContent = 'Allow browser storage, then try signing in again.';
        }
    </script>
</body>
</html>
