<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="utf-8">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">

    <title>TaskOrbit</title>
    <meta name="application-name" content="TaskOrbit">
    <meta name="apple-mobile-web-app-title" content="TaskOrbit">
    <meta name="theme-color" content="#171d35">
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
    <link rel="icon" href="/icons/taskorbit-32.png" sizes="32x32" type="image/png">
    <link rel="icon" href="/icons/taskorbit-16.png" sizes="16x16" type="image/png">
    <link rel="icon" href="/icons/taskorbit.svg" sizes="any" type="image/svg+xml">
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" sizes="180x180">
    <link rel="manifest" href="/manifest.webmanifest">

    <script>
        try {
            const preference = localStorage.getItem('theme') || 'light';
            document.documentElement.classList.toggle('dark', preference === 'dark' || (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches));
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
