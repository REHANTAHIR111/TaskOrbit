@extends('emails.layout')
@section('content')
<h1 style="margin:0 0 12px;font-size:25px;line-height:1.25;letter-spacing:-.5px">Reset your password</h1>
<p style="font-size:15px;line-height:1.7;color:#53687b">Hello {{ $user->first_name ?? 'there' }}, we received a request to reset your TaskOrbit password.</p>
<p style="margin:26px 0"><a href="{{ $resetUrl }}" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#277faf;color:#fff;text-decoration:none;font-size:14px;font-weight:700">Reset password</a></p>
<p style="font-size:14px;line-height:1.7;color:#53687b">This link expires in {{ $expireMinutes }} minutes. If you didn’t request this, you can ignore this email.</p>
<p style="font-size:12px;line-height:1.6;color:#8293a3;word-break:break-all">If the button doesn’t work, use this link: <a href="{{ $resetUrl }}" style="color:#277faf">{{ $resetUrl }}</a></p>
@endsection
