@extends('emails.layout')
@section('content')
<h1 style="margin:0 0 12px;font-size:25px;line-height:1.25;letter-spacing:-.5px">You’re invited to {{ $workspaceName }}</h1>
<p style="font-size:15px;line-height:1.7;color:#53687b">{{ $senderName }} invited you to work together on TaskOrbit. Sign in or create an account, then enter this one-time code in Workspaces:</p>
<p style="margin:24px 0;padding:17px 20px;border-left:3px solid #2588bd;background:#f2f8fc;word-break:break-all;font-size:19px;font-weight:700;letter-spacing:1px">{{ $code }}</p>
<p style="font-size:14px;line-height:1.7;color:#53687b">The code expires in 7 days. A workspace admin will approve your request before you join.</p>
<p style="margin:26px 0"><a href="{{ rtrim(config('app.frontend_base_url', config('app.url')), '/') }}/workspaces" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#277faf;color:#fff;text-decoration:none;font-size:14px;font-weight:700">Open Workspaces</a></p>
@endsection
