<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>TaskOrbit · Cloud files</title></head>
<body style="font:14px system-ui;background:#242527;color:#eee;padding:24px">
<p>{{ $error ?: 'Return to TaskOrbit to select a file.' }}</p>
<script>
    if (window.opener) {
        window.opener.postMessage({ type: 'taskorbit:cloud', files: @js($files), error: @js($error) }, location.origin);
        window.close();
    }
</script>
</body>
</html>
