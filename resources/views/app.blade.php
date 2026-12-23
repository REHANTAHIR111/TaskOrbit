<!DOCTYPE html>
<html lang="en">

<head>
    @php
        $assetPrefix = trim((string) config('app.public_asset_prefix', ''), '/');
        $publicAssetBase = rtrim(url($assetPrefix ? '/' . $assetPrefix : '/'), '/');
    @endphp
    <meta charset="utf-8">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <meta name="taskorbit-api-base" content="{{ url('/api') }}/">
    <meta name="taskorbit-asset-base" content="{{ $publicAssetBase }}/">

    <title>TaskOrbit</title>
    <meta name="application-name" content="TaskOrbit">
    <meta name="apple-mobile-web-app-title" content="TaskOrbit">
    <meta name="theme-color" content="#f3ded5">
    <link rel="icon" href="{{ $publicAssetBase }}/favicon.ico" sizes="16x16 32x32 48x48">
    <link rel="icon" href="{{ $publicAssetBase }}/icons/taskorbit-32.png" sizes="32x32" type="image/png">
    <link rel="icon" href="{{ $publicAssetBase }}/icons/taskorbit-16.png" sizes="16x16" type="image/png">
    <link rel="icon" href="{{ $publicAssetBase }}/icons/taskorbit.svg" sizes="any" type="image/svg+xml">
    <link rel="apple-touch-icon" href="{{ $publicAssetBase }}/icons/apple-touch-icon.png" sizes="180x180">
    <link rel="manifest" href="{{ $publicAssetBase }}/manifest.webmanifest">

    <script>
        try {
            const preference = localStorage.getItem('theme') || 'light';
            const dark = preference === 'dark' || (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
            document.documentElement.classList.toggle('dark', dark);
            document.querySelector('meta[name="theme-color"]').content = dark ? '#271719' : '#f3ded5';
        } catch (_) {}
    </script>

    @viteReactRefresh
    @vite(['resources/js/src/main.tsx'])
</head>

<body>
    <noscript>
        <strong>We're sorry but Task Orbit doesn't work properly without JavaScript enabled. Please enable it to continue.</strong>
    </noscript>

    <div id="root"></div>
</body>

</html>
