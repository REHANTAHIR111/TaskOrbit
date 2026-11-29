<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset your TaskOrbit password</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#172033;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e9f2;border-radius:16px;">
        <tr>
            <td style="padding:36px 40px 16px;">
                <div style="font-size:22px;font-weight:700;letter-spacing:-0.5px;color:#172033;">TaskOrbit</div>
                <h1 style="margin:28px 0 12px;font-size:26px;line-height:1.25;color:#172033;">Reset your password</h1>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.7;color:#536078;">
                    Hello {{ $user->first_name ?? 'there' }}, we received a request to reset the password for your TaskOrbit account.
                </p>
                <p style="margin:0 0 28px;">
                    <a href="{{ $resetUrl }}" style="display:inline-block;padding:14px 24px;border-radius:9px;background:#3659c9;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;">Reset password</a>
                </p>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.7;color:#536078;">
                    This link will expire in {{ $expireMinutes }} minutes. If you did not request a password reset, you can safely ignore this email.
                </p>
                <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#7b8496;">
                    If the button does not work, copy and paste this link into your browser:<br>
                    <a href="{{ $resetUrl }}" style="color:#3659c9;word-break:break-all;">{{ $resetUrl }}</a>
                </p>
            </td>
        </tr>
        <tr>
            <td style="padding:20px 40px 30px;border-top:1px solid #edf0f5;font-size:12px;color:#8992a3;">
                This is an automated security email from TaskOrbit.
            </td>
        </tr>
    </table>
</body>
</html>
